import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { access, newBusiness, validateBusiness, businessSettings, recordFields,
  websiteDefaults, publicWebsite, validateWebsite, offerFields, formatPersonName } from './public/model.js';

const limit = 2 * 1024 * 1024;
const settingsFields = [...businessSettings, 'modules'];
const modules = ['catalog', 'branches', 'offers'];
const pick = (value, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(value ?? {}, key)).map(key => [key, value[key]]));
const fail = (status, message) => Object.assign(new Error(message), { status });
const badData = () => fail(422, 'Revisa los datos antes de guardar.');

const displayNameOf = value => formatPersonName(value).slice(0, 100);

function accountNameOf(metadata) {
  const given = displayNameOf(metadata?.given_name);
  const family = displayNameOf(metadata?.family_name);
  return given && family ? [given.split(' ')[0], family.split(' ')[0]].join(' ') : displayNameOf(metadata?.full_name);
}

export function createHostedOffice({ supabaseUrl, publicKey, serviceKey, origin, pilotEmails = [], integrationEmail = process.env.OFICIO_INTEGRATION_EMAIL, fetcher = fetch, hostedBackend, adminOrigins = [] }) {
  const site = new URL(origin);
  const provider = hostedBackend ? null : new URL(supabaseUrl);
  if (!['https:', 'http:'].includes(site.protocol) || site.origin !== origin ||
      (site.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(site.hostname)) ||
      (!hostedBackend && (provider.protocol !== 'https:' || !publicKey || !serviceKey || publicKey === serviceKey))) {
    throw new Error('Revisa la configuración del servidor y OFICIO_ORIGIN.');
  }
  const mountedOrigins = new Set(adminOrigins);
  const secure = site.protocol === 'https:';
  const cookieName = secure ? '__Host-oficio' : 'oficio-local';
  const allowed = new Set(pilotEmails.map(email => email.trim().toLowerCase()).filter(Boolean));
  const isAllowed = async email => !allowed.size || allowed.has(email?.toLowerCase()) ||
    (Boolean(email) && await rpc('team_allowed', { p_email: email }).catch(() => false));
  const recoveryCookieName = cookieName + '-recovery';
  const initialCookieName = cookieName + '-initial';
  function cookie(token, seconds, name = cookieName) {
    return name + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + seconds + (secure ? '; Secure' : '');
  }
  function readCookie(request, name) {
    return request.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(name + '='))?.slice(name.length + 1);
  }
  const files = new Map(Object.entries({
    '/': [new URL('./panel.html', import.meta.url), 'text/html'],
    '/app.js': [new URL('./public/app.js', import.meta.url), 'text/javascript'],
    '/model.js': [new URL('./public/model.js', import.meta.url), 'text/javascript', new URL('./public/model.mjs', import.meta.url)],
    '/styles.css': [new URL('./public/styles.css', import.meta.url), 'text/css'],
    '/store.js': [new URL('./public/store.js', import.meta.url), 'text/javascript'],
    '/catalog-csv.js': [new URL('./public/catalog-csv.js', import.meta.url), 'text/javascript'],
    '/qr.js': [new URL('./public/qr.js', import.meta.url), 'text/javascript'],
    '/oficio-marca-clara.svg': [new URL('./public/oficio-marca-clara.svg', import.meta.url), 'image/svg+xml'],
    '/oficio-marca-oscura.svg': [new URL('./public/oficio-marca-oscura.svg', import.meta.url), 'image/svg+xml'],
    '/oficio-favicon.svg': [new URL('./public/oficio-favicon.svg', import.meta.url), 'image/svg+xml'],
    '/embed.js': [new URL('./public/embed.js', import.meta.url), 'text/javascript'],
  }));

  async function upstream(path, { key = publicKey, token, payload, method = 'POST' } = {}) {
    if (hostedBackend) return hostedBackend.upstream(path, { token, payload, method });
    return fetcher(new URL(path, provider), {
      method, signal: AbortSignal.timeout(10000), headers: {
        apikey: key, 'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      }, body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  }

  function authAdmin(path, method, payload) {
    if (hostedBackend) return hostedBackend.authAdmin(path, method, payload);
    return upstream('/auth/v1/admin/users' + path, {
      key: serviceKey, token: serviceKey.startsWith('sb_secret_') ? undefined : serviceKey, method, payload,
    });
  }

  async function rpc(name, payload) {
    if (hostedBackend) return hostedBackend.rpc(name, payload);
    const response = await upstream('/rest/v1/rpc/oficio_' + name, { key: serviceKey,
      token: serviceKey.startsWith('sb_secret_') ? undefined : serviceKey, payload });
    if (!response.ok) throw fail(502, 'No se pudo consultar la base de datos.');
    return response.json();
  }

  async function json(request) {
    let bytes = 0;
    const chunks = [];
    for await (const part of request) {
      bytes += part.length;
      if (bytes > limit) throw fail(413, 'La solicitud supera el límite permitido.');
      chunks.push(part);
    }
    try {
      const data = JSON.parse(Buffer.concat(chunks));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error();
      return data;
    } catch { throw fail(400, 'Envía un objeto JSON válido.'); }
  }

  // Website integration belongs to the verified Oficio operator, not delegated business admins.
  const integrationOperator = (integrationEmail ?? '').trim().toLowerCase();
  const mayManageWebsite = user => Boolean(integrationOperator && user.email_confirmed_at) &&
    user.email?.toLowerCase() === integrationOperator;

  const session = async user => {
    await rpc('team_claim', { p_actor: user.id }).catch(() => {});
    const businesses = (await rpc('list', { p_actor: user.id })).map(business => {
      const { website, ...details } = business;
      const canManageWebsite = business.accessRole === 'admin' && mayManageWebsite(user);
      return canManageWebsite ? { ...details, website, canManageWebsite } : details;
    });
    return { role: businesses[0]?.accessRole ?? 'admin', businesses, accountEmail: user.email,
      accountName: accountNameOf(user.user_metadata) };
  };
  const guest = { role: '', businesses: [] };
  const initialSession = { ...guest, mustChangePassword: true };
  const temporaryPassword = user => user?.app_metadata?.oficio_initial_password === true;

  async function handle(request, response) {
    const requestedPath = new URL(request.url, site).pathname;
    const mounted = mountedOrigins.size > 0 && (requestedPath === '/admin' || requestedPath.startsWith('/admin/'));
    const path = mounted ? requestedPath.slice('/admin'.length) || '/' : requestedPath;
    const approvedOrigin = mounted ? mountedOrigins.has(request.headers.origin) : request.headers.origin === origin;
    const { method } = request;
    const send = (status, data, headers = {}) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
      response.end(JSON.stringify(data));
    };
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self' https://carnecol-revision.vercel.app; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    if (secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');

    const asset = method === 'GET' && files.get(path);
    if (asset) {
      const [source, type, bundledSource] = asset;
      let content;
      try {
        content = readFileSync(source, 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT' || !bundledSource) throw error;
        content = readFileSync(bundledSource, 'utf8');
      }
      if (path === '/') {
        content = content.replace('<head>', '<head><meta name="panel-server" content="hosted">');
        if (mounted) content = content.replace(/((?:href|src|srcset)=")\.\//g, '$1/admin/');
      }
      response.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      return response.end(content);
    }
    const published = path.match(/^\/api\/public\/website\/([a-f0-9]{48})$/);
    if (method === 'GET' && published) {
      const business = await rpc('public', { p_key: published[1] });
      if (!business) throw fail(404, 'Publicación no disponible.');
      return send(200, publicWebsite(business, business.website), { 'Access-Control-Allow-Origin': '*' });
    }
    if (!path.startsWith('/api/')) throw fail(404, 'Ruta desconocida.');
    if (method !== 'GET' && (!approvedOrigin ||
      !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? ''))) {
      throw fail(403, 'La solicitud debe venir desde Oficio.');
    }
    if (Number(request.headers['content-length']) > limit) throw fail(413, 'La solicitud supera el límite permitido.');
    const token = readCookie(request, cookieName);
    const initialToken = readCookie(request, initialCookieName);

    if (method === 'POST' && ['/api/signup', '/api/login', '/api/recover'].includes(path)) {
      const data = await json(request);
      const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
      const password = data.password;
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          (path !== '/api/recover' && (typeof password !== 'string' || password.length < 12 || password.length > 72 || Buffer.byteLength(password) > 72))) throw badData();
      if (!(await isAllowed(email))) throw fail(403, 'El piloto todavía no está abierto para este correo.');
      if (path === '/api/signup' || path === '/api/recover') {
        const registration = path === '/api/signup';
        const verifier = registration ? '' : randomBytes(32).toString('base64url');
        const res = await upstream(registration ? '/auth/v1/signup' : '/auth/v1/recover', {
          payload: registration ? { email, password } : {
            email, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 's256',
          },
        });
        if (res.status === 429) throw fail(429, 'Espera unos minutos antes de volver a intentarlo.');
        if (res.status >= 500) throw fail(502, 'El servicio de correo no está disponible.');
        if (registration && res.ok && (await res.json()).access_token) throw fail(503, 'El registro debe exigir confirmación de correo.');
        return send(200, { message: registration ? 'Si el registro está disponible, recibirás un correo de confirmación.' :
          hostedBackend ? 'Si la cuenta existe, recibirás un correo para cambiar tu contraseña.' :
            'Si la cuenta existe, recibirás un correo de recuperación. Ábrelo en este mismo navegador.' },
          registration || hostedBackend ? {} : { 'Set-Cookie': cookie(verifier, 1800, recoveryCookieName) });
      }
      const result = await upstream('/auth/v1/token?grant_type=password', { payload: { email, password } });
      if (!result.ok) throw fail(result.status === 429 ? 429 : 401, 'No pudimos iniciar sesión. Revisa el correo, la contraseña y la confirmación.');
      const auth = await result.json();
      if (!auth.user?.email_confirmed_at || !auth.user?.id || !auth.access_token) throw fail(401, 'Confirma tu correo antes de iniciar sesión.');
      if (temporaryPassword(auth.user)) {
        return send(200, initialSession, { 'Set-Cookie': [cookie('', 0), cookie(auth.access_token, Math.min(auth.expires_in || 900, 900), initialCookieName)] });
      }
      return send(200, await session(auth.user), { 'Set-Cookie': [cookie(auth.access_token, Math.min(auth.expires_in || 3600, 3600)), cookie('', 0, initialCookieName)] });
    }

    if (method === 'POST' && ['/api/confirm', '/api/reset'].includes(path)) {
      const reset = path === '/api/reset';
      const data = await json(request);
      if (typeof data.token !== 'string' || !/^[A-Za-z0-9_-]{16,256}$/.test(data.token) ||
          (reset && (typeof data.password !== 'string' || data.password.length < 12 || Buffer.byteLength(data.password) > 72))) throw badData();
      const verifier = data.pkce === true && reset ? readCookie(request, recoveryCookieName) : undefined;
      if (data.pkce === true && !/^[A-Za-z0-9_-]{43}$/.test(verifier ?? '')) {
        throw fail(400, 'Solicita otro enlace y ábrelo en el mismo navegador.');
      }
      const result = verifier
        ? await upstream('/auth/v1/token?grant_type=pkce', { payload: { auth_code: data.token, code_verifier: verifier } })
        : await upstream('/auth/v1/verify', { payload: { token_hash: data.token, type: reset ? 'recovery' : 'email' } });
      if (!result.ok) throw fail(400, 'El enlace caducó o ya fue utilizado.');
      if (reset) {
        const auth = await result.json();
        if (!auth.access_token || !(await isAllowed(auth.user?.email))) throw fail(403, 'El enlace no está disponible.');
        const updated = await upstream('/auth/v1/user', { method: 'PUT', token: auth.access_token, payload: { password: data.password } });
        if (!updated.ok) throw fail(400, 'No se pudo actualizar la contraseña. Solicita un nuevo enlace.');
      }
      return send(200, { message: reset ? 'Contraseña actualizada. Ya puedes ingresar.' : 'Correo confirmado. Ya puedes ingresar.' },
        { 'Set-Cookie': [cookie('', 0), cookie('', 0, recoveryCookieName)] });
    }

    if (method === 'POST' && path === '/api/logout') {
      for (const activeToken of [token, initialToken]) {
        if (activeToken) await upstream('/auth/v1/logout?scope=local', { token: activeToken }).catch(() => {});
      }
      return send(200, {}, { 'Set-Cookie': [cookie('', 0), cookie('', 0, initialCookieName)] });
    }
    if (initialToken && /^[A-Za-z0-9_.-]{32,4096}$/.test(initialToken) &&
        ((method === 'GET' && path === '/api/session') || (method === 'POST' && path === '/api/initial-password'))) {
      const result = await upstream('/auth/v1/user', { token: initialToken, method: 'GET' });
      const initial = result.ok ? await result.json() : null;
      if (initial?.id && temporaryPassword(initial) && await isAllowed(initial.email)) {
        if (method === 'GET') return send(200, initialSession);
        const { password, previousPassword } = await json(request);
        if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 72 ||
            typeof previousPassword !== 'string' || Buffer.byteLength(previousPassword) > 72 ||
            password === previousPassword) throw fail(422, 'Usa una contraseña nueva de 12 a 72 caracteres.');
        const check = await upstream('/auth/v1/token?grant_type=password', {
          payload: { email: initial.email, password: previousPassword },
        });
        if (!check.ok) throw fail(check.status === 429 ? 429 : 422, 'Revisa la contraseña temporal e inténtalo de nuevo.');
        const updated = await authAdmin('/' + (initial.firebaseUid ?? initial.id), 'PUT', {
          password, app_metadata: { oficio_initial_password: false },
        });
        if (!updated.ok) throw fail(422, 'No se pudo cambiar la contraseña. Prueba con una diferente.');
        await upstream('/auth/v1/logout?scope=global', { token: initialToken }).catch(() => {});
        return send(200, { message: 'Contraseña cambiada. Inicia sesión con tu contraseña nueva.' },
          { 'Set-Cookie': [cookie('', 0), cookie('', 0, initialCookieName)] });
      }
    }
    if (method === 'POST' && path === '/api/initial-password') throw fail(401, 'Inicia sesión otra vez con la contraseña temporal.');

    let user;
    if (token && /^[A-Za-z0-9_.-]{32,4096}$/.test(token)) {
      const result = await upstream('/auth/v1/user', { token, method: 'GET' });
      if (result.ok) user = await result.json();
      if (!user?.email_confirmed_at || !user?.id || temporaryPassword(user) || !(await isAllowed(user.email))) user = undefined;
    }
    if (method === 'GET' && path === '/api/session') return send(200, user ? await session(user) : guest);
    if (!user) throw fail(401, 'Inicia sesión de nuevo.');

    const team = path.match(/^\/api\/business\/([a-f0-9-]{36})\/team$/);
    if (team && ['GET', 'POST'].includes(method)) {
      const { action, email, role, fullName, givenName, familyName } = method === 'GET' ? { action: 'list' } : await json(request);
      const roles = ['owner', 'editor', 'reader'];
      const address = typeof email === 'string' ? email.trim().toLowerCase() : '';
      if (method === 'POST' && (!['create', 'role', 'remove'].includes(action) || address.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || (action !== 'remove' && !roles.includes(role)))) throw badData();

      const teamRequest = (operation, targetEmail = null, targetRole = null) => rpc('team', {
        p_actor: user.id, p_id: team[1], p_action: operation, p_email: targetEmail, p_role: targetRole,
      });
      const checkTeam = result => {
        if (result.code === 403) throw fail(403, 'Tu perfil o la suscripción no permiten gestionar este equipo.');
        if (result.code === 409) throw fail(409, 'No se puede cambiar ese acceso o el equipo alcanzó su límite.');
        if (result.code !== 200) throw badData();
        return result.members;
      };
      if (action === 'list') return send(200, { members: checkTeam(await teamRequest('list')) });
      if (action === 'remove') return send(200, { members: checkTeam(await teamRequest('remove', address)) });
      const members = checkTeam(await teamRequest('list'));
      const member = members.find(entry => entry.email === address);
      if (action === 'role') {
        if (!member?.editable || member.status !== 'active') throw fail(409, 'Este acceso no se puede editar.');
        return send(200, { members: checkTeam(await teamRequest('invite', address, role)) });
      }
      if (member?.status === 'active') throw fail(409, 'Ya existe una cuenta para ese correo en este equipo.');
      if (members.filter(entry => entry.status !== 'expired').length >= 50 && !member) throw fail(409, 'El equipo alcanzó su límite.');
      const business = (await session(user)).businesses.find(entry => entry.id === team[1]);
      if (!business || ['expired', 'suspended'].includes(business.subscription_state ?? business.status)) {
        throw fail(403, 'La suscripción no permite crear usuarios.');
      }
      const name = displayNameOf(fullName);
      if (fullName !== undefined && (!name || typeof fullName !== 'string' || fullName.trim().length > 100)) {
        throw fail(422, 'Escribe un nombre de hasta 100 caracteres.');
      }
      const given = displayNameOf(givenName);
      const family = displayNameOf(familyName);
      if ((givenName !== undefined || familyName !== undefined) &&
          (!given || !family || givenName.trim().length > 100 || familyName.trim().length > 100)) {
        throw fail(422, 'Escribe los nombres y apellidos, hasta 100 caracteres por campo.');
      }
      const metadata = given && family
        ? { given_name: given, family_name: family, full_name: given + ' ' + family }
        : name ? { full_name: name } : null;
      const password = 'Of!' + randomBytes(18).toString('base64url');
      const created = await authAdmin('', 'POST', {
        email: address, password, email_confirm: true, app_metadata: { oficio_initial_password: true },
        ...(metadata ? { user_metadata: metadata } : {}),
      });
      if (!created.ok) {
        if (created.status === 429) throw fail(429, 'Espera unos minutos antes de crear más cuentas.');
        const detail = await created.json().catch(() => ({}));
        if (detail.error_code === 'email_exists' || detail.error_code === 'user_already_exists' || created.status === 409) {
          throw fail(409, 'Ese correo ya tiene una cuenta de Oficio.');
        }
        throw fail(502, 'No se pudo crear la cuenta. Revisa el correo o vuelve a intentarlo.');
      }
      const createdUser = await created.json();
      if (!createdUser.id) throw fail(502, 'El servicio de acceso no confirmó la creación de la cuenta.');
      const assigned = await teamRequest('invite', address, role);
      if (assigned.code !== 200) {
        // Only remove the account just created when the assignment explicitly failed.
        await authAdmin('/' + createdUser.id, 'DELETE').catch(() => {});
      }
      return send(201, { members: checkTeam(assigned), temporaryPassword: password });
    }

    if (method === 'POST' && path === '/api/business') {
      const { name, template } = await json(request);
      const id = randomUUID();
      const data = typeof name === 'string' && typeof template === 'string' && newBusiness(id, name.trim(), template);
      if (!data || !validateBusiness(data, id)) throw badData();
      const code = await rpc('create', { p_actor: user.id, p_id: id, p_data: data });
      if (code !== 201) throw fail(code, 'No se pudo crear el negocio.');
      return send(201, { ...data, version: 1, accessRole: 'admin' });
    }

    const target = path.match(/^\/api\/business\/([a-f0-9-]{36})\/(settings|website|catalog|offers|branches)$/);
    if (method !== 'PUT' || !target) throw fail(404, 'Ruta desconocida.');
    const [, id, section] = target;
    if (section === 'website' && !mayManageWebsite(user)) {
      throw fail(403, 'Tu perfil no tiene acceso a la conexión web.');
    }
    const { businesses } = await session(user);
    const current = businesses.find(business => business.id === id);
    if (!current || !access(current.accessRole, section)) throw fail(403, 'Tu perfil no tiene acceso a este cambio.');
    const { data, version } = await json(request);
    if (version !== current.version) throw fail(409, 'Actualiza la página antes de volver a guardar.');
    if (modules.includes(section) && !current.modules[section]) throw fail(409, 'Activa el módulo antes de editarlo.');
    const { accessRole, canManageWebsite, version: oldVersion, ...next } = current;
    let key = null;
    if (section === 'website') {
      next.website = pick(data, Object.keys(websiteDefaults));
      if (!validateWebsite(next.website) || typeof data?.publish !== 'boolean') throw badData();
      if (data.publish) key = current.website?.key ?? randomBytes(24).toString('hex');
    } else if (section === 'settings') {
      Object.assign(next, pick(data, settingsFields));
      next.modules = pick(next.modules, modules);
    } else {
      if (!Array.isArray(data?.[section])) throw badData();
      next[section] = data[section].map(item => pick(item, ['id', 'name', 'detail', 'value', 'active', ...recordFields, ...(section === 'offers' ? offerFields : section === 'catalog' ? ['image'] : [])]));
    }
    if (next.website) delete next.website.key;
    if (!validateBusiness(next, id)) throw badData();
    const code = await rpc('update', { p_actor: user.id, p_id: id, p_version: version, p_section: section, p_data: next, p_key: key });
    if (code !== 200) throw fail(code, 'No se pudo guardar. Revisa tus permisos y actualiza la página.');
    const updated = (await session(user)).businesses.find(business => business.id === id);
    return send(200, updated);
  }

  return createServer({ requestTimeout: 30000, headersTimeout: 10000 }, (request, response) => {
    handle(request, response).catch(error => {
      if (response.headersSent) return response.destroy();
      response.writeHead(error.status ?? 502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: error.status ? error.message : 'El servicio no está disponible.' }));
    });
  });
}

if (import.meta.main) {
  const server = createHostedOffice({
    supabaseUrl: process.env.SUPABASE_URL, publicKey: process.env.SUPABASE_PUBLISHABLE_KEY,
    serviceKey: process.env.SUPABASE_SECRET_KEY, origin: process.env.OFICIO_ORIGIN,
    pilotEmails: (process.env.OFICIO_PILOT_EMAILS ?? '').split(','),
  });
  server.listen(Number(process.env.PORT ?? 3000), process.env.HOST ?? '127.0.0.1');
}
