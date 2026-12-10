import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { access, validateBusiness, newBusiness, businessSettings, recordFields, publicWebsite, validateWebsite, websiteDefaults } from './public/model.js';
import { createAuth, prepareSeedAccounts } from './src/auth.js';
import { openDatabase } from './src/db.js';
import { applySecurityHeaders, error, handleRequestError, readBody, send, validateJsonRequest } from './src/http.js';

const catalogSettings = [...businessSettings, 'modules'];
const select = (data, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(data ?? {}, key)).map(key => [key, data[key]]));
const businessNotFound = response => error(response, 404, 'Negocio no encontrado.');
const subscriptionInactive = response => error(response, 403, 'La suscripción de este negocio está inactiva o vencida.');

function serialize(record, role = 'admin') {
  if (!record) return null;
  const business = { ...JSON.parse(record.data), version: record.version };
  if (record.plan !== undefined) {
    Object.assign(business, { plan: record.plan, status: record.status, expires_at: record.expires_at, subscription_state: record.subscription_state, accessRole: role });
  }
  if (role !== 'admin') delete business.website;
  return business;
}

export async function createPanel({
  database = 'data/panel.db', accounts = [], secureCookie = false, singleBusiness = false, mountAdmin = false, publicOrigin,
} = {}) {
  if (publicOrigin) {
    const address = new URL(publicOrigin);
    if (address.origin !== publicOrigin || address.protocol !== (secureCookie ? 'https:' : 'http:')) {
      throw new Error('PANEL_ORIGIN debe ser el origen público, con el protocolo correspondiente a PANEL_SECURE_COOKIE.');
    }
  }
  let db;
  if (accounts.length || (database !== ':memory:' && existsSync(database))) {
    db = openDatabase(database, { seedExamples: !singleBusiness });
    try {
      if (!singleBusiness && !db.hasUsers() && accounts.length) db.seedUsers(await prepareSeedAccounts(accounts));
      if (!db.hasUsers()) {
        db.close();
        db = undefined;
      }
    } catch (problem) {
      db.close();
      throw problem;
    }
  }
  const demo = !db;
  if (singleBusiness && demo) throw new Error('Primero inicializa la instalación con npm run oficio:instalar.');
  const auth = createAuth(db, secureCookie, mountAdmin ? '/admin/' : '/');
  const files = new Map([
    ['/', ['index.html', 'text/html']],
    ['/index.html', ['index.html', 'text/html']],
    ['/app.js', ['app.js', 'text/javascript']],
    ['/store.js', ['store.js', 'text/javascript']],
    ['/catalog-csv.js', ['catalog-csv.js', 'text/javascript']],
    ['/qr.js', ['qr.js', 'text/javascript']],
    ['/model.js', ['model.js', 'text/javascript']],
    ['/styles.css', ['styles.css', 'text/css']],
    ['/oficio-marca-oscura.svg', ['oficio-marca-oscura.svg', 'image/svg+xml']],
    ['/oficio-marca-clara.svg', ['oficio-marca-clara.svg', 'image/svg+xml']],
    ['/oficio-favicon.svg', ['oficio-favicon.svg', 'image/svg+xml']],
  ]);
  const assets = new Map([...files].map(([url, [name, mime]]) => {
    let body = readFileSync(new URL('./public/' + name, import.meta.url), 'utf8');
    if (mime === 'text/html' && !demo) body = body.replace('<head>', '<head><meta name="panel-server" content="true">');
    if (mime === 'text/html' && singleBusiness) body = body.replace('<head>', '<head><meta name="panel-installation" content="single">');
    return [url, { body, mime }];
  }));

  function view(user, username) {
    if (!user) return { role: '', businesses: [] };
    const businesses = [];
    for (const member of db.memberships(username)) {
      const business = serialize(db.row(member.business_id), member.role);
      if (!business) return null;
      businesses.push(business);
    }
    return { role: user.role, businesses };
  }

  async function handle(request, response) {
    applySecurityHeaders(response);
    const url = new URL(request.url, 'http://localhost');
    let { pathname: path } = url;
    const { method } = request;
    const publicRoute = path.match(/^\/api\/public\/website\/([a-f0-9]{48})$/);
    if (mountAdmin && !publicRoute) {
      if (path === '/admin' && method === 'GET') {
        response.writeHead(308, { Location: '/admin/' + url.search });
        return response.end();
      }
      if (!path.startsWith('/admin/')) return error(response, 404, 'Ruta desconocida.');
      path = path.slice('/admin'.length);
    }
    if (assets.has(path) && method === 'GET') {
      const { body, mime } = assets.get(path);
      response.writeHead(200, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      return response.end(body);
    }
    if (demo || !path.startsWith('/api/')) return error(response, 404, 'Ruta desconocida.');
    if (publicRoute && method === 'GET') {
      const record = db.publishedRow(publicRoute[1]);
      if (!record) return error(response, 404, 'Publicación no disponible.');
      const business = serialize(record);
      return send(response, 200, publicWebsite(business, business.website), { 'Access-Control-Allow-Origin': '*' });
    }

    const invalidRequest = validateJsonRequest(request, secureCookie, publicOrigin);
    if (invalidRequest) return error(response, invalidRequest.status, invalidRequest.message);
    const now = Date.now();
    const { token, username, user } = auth.getSession(request, now);
    if (path === '/api/session' && method === 'GET') {
      const accountView = view(user, username);
      if (!accountView) return businessNotFound(response);
      return send(response, 200, accountView);
    }

    if (path === '/api/login' && method === 'POST') {
      const credentials = await auth.authenticate(request, now);
      if (!credentials.account) return error(response, credentials.status, credentials.message);
      const { account, name } = credentials;
      const accountView = view(account, name);
      if (!accountView) return businessNotFound(response);
      return send(response, 200, accountView, { 'Set-Cookie': auth.startSession(token, name, now) });
    }

    if (path === '/api/logout' && method === 'POST') {
      return send(response, 200, {}, { 'Set-Cookie': auth.endSession(token) });
    }

    if (path === '/api/business' && method === 'POST') {
      if (!user) return error(response, 401, 'Inicia sesión de nuevo.');
      if (singleBusiness || user.role !== 'admin') return error(response, 403, 'Tu perfil no puede crear negocios.');
      const { name, template } = await readBody(request);
      const id = randomUUID();
      const business = typeof name === 'string' && typeof template === 'string' && newBusiness(id, name.trim(), template);
      if (!business || !validateBusiness(business, id)) return error(response, 422, 'Revisa el nombre y la plantilla.');
      if (!db.createBusiness(business, username)) {
        return error(response, 409, 'Puedes tener hasta 20 espacios de trabajo.');
      }
      return send(response, 201, serialize(db.row(id), 'admin'));
    }

    const target = path.match(/^\/api\/business\/([a-z0-9-]{1,80})\/(settings|catalog|offers|branches|website)$/);
    if (!target || method !== 'PUT') return error(response, 404, 'Ruta desconocida.');
    if (!user) return error(response, 401, 'Inicia sesión de nuevo.');
    const [, id, section] = target;
    const member = db.membership(username, id);
    if (!member || !access(member.role, section)) {
      return error(response, 403, 'Tu perfil no tiene acceso a este cambio.');
    }
    const { data, version } = await readBody(request);
    const current = serialize(db.row(id));
    if (!current) return businessNotFound(response);
    if (current.subscription_state !== 'active') return subscriptionInactive(response);
    if (current.version !== version) return error(response, 409, 'Otro cambio se guardó primero. Actualiza la página y vuelve a intentarlo.');
    if (section !== 'settings' && section !== 'website' && !current.modules[section]) return error(response, 409, 'Activa este módulo antes de editarlo.');
    const update = { ...current, ...select(data, section === 'settings' ? catalogSettings : [section]) };
    if (section === 'website') {
      const settings = select(data, Object.keys(websiteDefaults));
      if (!validateWebsite(settings) || typeof data?.publish !== 'boolean') {
        return error(response, 422, 'Revisa la configuración del sitio.');
      }
      update.website = settings;
      if (data.publish) update.website.key = current.website?.key ?? randomBytes(24).toString('hex');
    } else if (section === 'settings') update.modules = select(update.modules, ['catalog', 'offers', 'branches']);
    else if (Array.isArray(update[section])) {
      update[section] = update[section].map(item => select(item, ['id', 'name', 'detail', 'value', 'active', ...recordFields]));
    } else return error(response, 422, 'Revisa los datos antes de guardar.');
    for (const key of ['version', 'plan', 'status', 'expires_at', 'subscription_state', 'accessRole']) delete update[key];
    if (!validateBusiness(update, id)) return error(response, 422, 'Revisa los datos antes de guardar.');
    const changes = db.saveBusiness(id, update, version, username, section);
    const currentMember = db.membership(username, id);
    const updated = serialize(db.row(id), currentMember?.role);
    if (!updated) return businessNotFound(response);
    if (!currentMember || !access(currentMember.role, section)) return error(response, 403, 'Tu perfil no tiene acceso a este cambio.');
    if (!changes && updated.subscription_state !== 'active') return subscriptionInactive(response);
    if (!changes) return error(response, 409, 'Otro cambio se guardó primero. Actualiza la página.');
    return send(response, 200, updated);
  }

  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, (request, response) => {
    handle(request, response).catch(problem => handleRequestError(response, problem));
  });
  server.on('close', () => db?.close());
  return server;
}

if (import.meta.main) {
  const accounts = JSON.parse(process.env.PANEL_ACCOUNTS ?? '[]');
  if (!Array.isArray(accounts) || (process.env.PANEL_ACCOUNTS && !accounts.length)) throw new Error('PANEL_ACCOUNTS debe incluir al menos una cuenta.');
  const server = await createPanel({
    accounts, database: process.env.PANEL_DB ?? 'data/panel.db', secureCookie: process.env.PANEL_SECURE_COOKIE === '1',
    singleBusiness: process.env.PANEL_SINGLE_BUSINESS === '1', mountAdmin: process.env.PANEL_MOUNT_ADMIN === '1',
    publicOrigin: process.env.PANEL_ORIGIN,
  });
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log('Oficio · http://' + host + ':' + server.address().port));
}
