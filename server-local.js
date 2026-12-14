import { scanWebsite } from './website-scan.js';
import { createServer } from 'node:http';
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { access, seed, validateBusiness, newBusiness, businessSettings, recordFields, publicWebsite, validateWebsite, websiteDefaults } from './public/model.js';

const derive = promisify(scrypt);
const roles = ['admin', 'editor', 'reader'];
const catalogSettings = [...businessSettings, 'modules'];
const cookieName = 'panel_session';
const lifetime = 8 * 60 * 60 * 1000;
const idleTime = 30 * 60 * 1000;
const maxBody = 2 * 1024 * 1024;
const headers = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
const select = (data, keys) => Object.fromEntries(keys.filter(key => Object.hasOwn(data ?? {}, key)).map(key => [key, data[key]]));

export async function createPanel({ database = 'data/panel.db', accounts = [], secureCookie = false } = {}) {
  const users = new Map();
  for (const account of accounts) {
    const { user, password, role, businesses } = account;
    if (typeof user !== 'string' || !user.trim() || user.length > 90 || typeof password !== 'string' || password.length < 12 ||
        password.length > 256 || !roles.includes(role) || !Array.isArray(businesses) || !businesses.length ||
        !businesses.every(id => seed.some(item => item.id === id)) || users.has(user)) {
      throw new Error('Revisa tus cuentas, roles y espacios. Las contraseñas requieren entre 12 y 256 caracteres.');
    }
    const salt = randomBytes(16);
    users.set(user, { salt, hash: await derive(password, salt, 64), role, businesses: new Set(businesses) });
  }
  const demo = users.size === 0;
  const files = new Map([
    ['/', ['index.html', 'text/html']],
    ['/index.html', ['index.html', 'text/html']],
    ['/app.js', ['app.js', 'text/javascript']],
    ['/model.js', ['model.js', 'text/javascript']],
    ['/styles.css', ['styles.css', 'text/css']],
    ['/store.js', ['store.js', 'text/javascript']],
    ['/catalog-csv.js', ['catalog-csv.js', 'text/javascript']],
    ['/qr.js', ['qr.js', 'text/javascript']],
    ['/oficio-marca-clara.svg', ['oficio-marca-clara.svg', 'image/svg+xml']],
    ['/oficio-marca-oscura.svg', ['oficio-marca-oscura.svg', 'image/svg+xml']],
    ['/oficio-favicon.svg', ['oficio-favicon.svg', 'image/svg+xml']],
  ]);
  const assets = new Map([...files].map(([url, [name, mime]]) => {
    let body = readFileSync(new URL(name === 'index.html' ? './panel.html' : './public/' + name, import.meta.url), 'utf8');
    if (mime === 'text/html' && !demo) body = body.replace('<head>', '<head><meta name="panel-server" content="true">');
    return [url, { body, mime }];
  }));

  let db;
  if (!demo) {
    if (database !== ':memory:') mkdirSync(dirname(resolve(database)), { recursive: true });
    db = new DatabaseSync(database);
    db.exec('PRAGMA busy_timeout = 5000; CREATE TABLE IF NOT EXISTS businesses (id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL)');
    db.exec('CREATE TABLE IF NOT EXISTS business_owners (business_id TEXT PRIMARY KEY, username TEXT NOT NULL)');
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS website_key ON businesses(json_extract(data, '$.website.key'))");
    const insert = db.prepare('INSERT OR IGNORE INTO businesses (id, data, version) VALUES (?, ?, 1)');
    for (const business of seed) insert.run(business.id, JSON.stringify(business));
  }

  const sessions = new Map();
  const attempts = new Map();
  let activeChecks = 0;
  const dummySalt = randomBytes(16);
  const row = id => db.prepare('SELECT data, version FROM businesses WHERE id = ?').get(id);
  const serialize = (record, role = 'admin') => {
    const business = { ...JSON.parse(record.data), version: record.version };
    if (role !== 'admin') delete business.website;
    return business;
  };
  const businessIds = (user, name) => new Set([...user.businesses, ...db.prepare(
    'SELECT business_id FROM business_owners WHERE username = ?'
  ).all(name).map(entry => entry.business_id)]);
  const view = (user, name) => user ? { role: user.role, businesses: [...businessIds(user, name)].map(id => serialize(row(id), user.role)) } :
    { role: '', businesses: [] };
  const cookie = (token, seconds) => cookieName + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
    seconds + (secureCookie ? '; Secure' : '');
  const tokenOf = request => request.headers.cookie?.match(/(?:^|;\s*)panel_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const send = (response, status, body, headers = {}) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    response.end(JSON.stringify(body));
  };
  const error = (response, status, message) => send(response, status, { error: message });

  async function readBody(request) {
    let bytes = 0;
    const chunks = [];
    for await (const chunk of request) {
      bytes += chunk.length;
      if (bytes > maxBody) throw new Error('Solicitud demasiado grande.');
      chunks.push(chunk);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Se requiere un objeto JSON.');
    return payload;
  }

  async function handle(request, response) {
    for (const [key, value] of Object.entries(headers)) response.setHeader(key, value);
    const path = new URL(request.url, 'http://localhost').pathname;
    const { method } = request;
    if (assets.has(path) && method === 'GET') {
      const { body, mime } = assets.get(path);
      response.writeHead(200, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      return response.end(body);
    }
    if (demo || !path.startsWith('/api/')) return error(response, 404, 'Ruta desconocida.');
    const publicRoute = path.match(/^\/api\/public\/website\/([a-f0-9]{48})$/);
    if (publicRoute && method === 'GET') {
      const record = db.prepare("SELECT data, version FROM businesses WHERE json_extract(data, '$.website.key') = ?")
        .get(publicRoute[1]);
      if (!record) return error(response, 404, 'Publicación no disponible.');
      const business = serialize(record);
      return send(response, 200, publicWebsite(business, business.website), { 'Access-Control-Allow-Origin': '*' });
    }
    const origin = request.headers.origin;
    const expectedOrigin = (secureCookie ? 'https://' : 'http://') + request.headers.host;
    if (method !== 'GET' && ((origin && origin !== expectedOrigin) || request.headers['sec-fetch-site'] === 'cross-site' ||
        !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? ''))) {
      return error(response, 415, 'La solicitud requiere JSON del mismo sitio.');
    }

    if (Number(request.headers['content-length']) > maxBody) return error(response, 413, 'Solicitud demasiado grande.');
    const now = Date.now();
    for (const [key, session] of sessions) if (session.until <= now || session.idleUntil <= now) sessions.delete(key);
    const token = tokenOf(request);
    const session = sessions.get(token);
    const user = users.get(session?.user);
    if (session) session.idleUntil = now + idleTime;
    if (path === '/api/session' && method === 'GET') return send(response, 200, view(user, session?.user));

    if (path === '/api/login' && method === 'POST') {
      const ip = request.socket.remoteAddress;
      for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
      const attempt = attempts.get(ip) ?? { count: 0, until: now + 15 * 60 * 1000 };
      if (attempts.size >= 4096 && !attempts.has(ip)) return error(response, 429, 'Intenta nuevamente en unos minutos.');
      if (attempt.count >= 15) return error(response, 429, 'Demasiados intentos. Vuelve a intentar en unos minutos.');
      attempt.count++;
      attempts.set(ip, attempt);
      const { user: name, password } = await readBody(request);
      const account = users.get(name);
      if (typeof password !== 'string' || password.length > 256) return error(response, 401, 'Usuario o contraseña incorrectos.');
      if (activeChecks >= 8 || sessions.size >= 4096) return error(response, 429, 'Intenta nuevamente en unos minutos.');
      activeChecks++;
      let hash;
      try { hash = await derive(password, account?.salt ?? dummySalt, 64); }
      finally { activeChecks--; }
      if (!account || !timingSafeEqual(hash, account.hash)) return error(response, 401, 'Usuario o contraseña incorrectos.');
      attempts.delete(ip);
      sessions.delete(token);
      const fresh = randomBytes(32).toString('hex');
      sessions.set(fresh, { user: name, until: now + lifetime, idleUntil: now + idleTime });
      return send(response, 200, view(account, name), { 'Set-Cookie': cookie(fresh, lifetime / 1000) });
    }

    if (path === '/api/logout' && method === 'POST') {
      sessions.delete(token);
      return send(response, 200, {}, { 'Set-Cookie': cookie('', 0) });
    }

    const scan = path.match(/^\/api\/business(?:\/([a-z0-9-]{1,80}))?\/scan-website$/);
    if (method === 'POST' && scan) {
      if (!user) return error(response, 401, 'Inicia sesión de nuevo.');
      if (scan[1] ? !businessIds(user, session.user).has(scan[1]) || !access(user.role, 'catalog') : user.role !== 'admin') {
        return error(response, 403, 'Tu perfil no puede analizar este sitio.');
      }
      const { url } = await readBody(request);
      try { return send(response, 200, await scanWebsite(url)); }
      catch (problem) { return error(response, problem.status ?? 502, problem.message); }
    }

    if (path === '/api/business' && method === 'POST') {
      if (!user) return error(response, 401, 'Inicia sesión de nuevo.');
      if (user.role !== 'admin') return error(response, 403, 'Tu perfil no puede crear negocios.');
      const { name, template } = await readBody(request);
      const id = randomUUID();
      const business = typeof name === 'string' && typeof template === 'string' && newBusiness(id, name.trim(), template);
      if (!business || !validateBusiness(business, id)) return error(response, 422, 'Revisa el nombre y la plantilla.');
      db.exec('BEGIN IMMEDIATE');
      try {
        if (businessIds(user, session.user).size >= 20) {
          db.exec('ROLLBACK');
          return error(response, 409, 'Puedes tener hasta 20 espacios de trabajo.');
        }
        db.prepare('INSERT INTO businesses VALUES (?, ?, 1)').run(id, JSON.stringify(business));
        db.prepare('INSERT INTO business_owners VALUES (?, ?)').run(id, session.user);
        db.exec('COMMIT');
      } catch (problem) {
        db.exec('ROLLBACK');
        throw problem;
      }
      return send(response, 201, { ...business, version: 1 });
    }

    const target = path.match(/^\/api\/business\/([a-z0-9-]{1,80})\/(settings|catalog|offers|branches|website)$/);
    if (!target || method !== 'PUT') return error(response, 404, 'Ruta desconocida.');
    if (!user) return error(response, 401, 'Inicia sesión de nuevo.');
    const [, id, section] = target;
    if (!businessIds(user, session.user).has(id) || !access(user.role, section)) return error(response, 403, 'Tu perfil no tiene acceso a este cambio.');
    const { data, version } = await readBody(request);
    const current = serialize(row(id));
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
    delete update.version;
    if (!validateBusiness(update, id)) return error(response, 422, 'Revisa los datos antes de guardar.');
    const result = db.prepare('UPDATE businesses SET data = ?, version = version + 1 WHERE id = ? AND version = ?')
      .run(JSON.stringify(update), id, version);
    if (!result.changes) return error(response, 409, 'Otro cambio se guardó primero. Actualiza la página.');
    return send(response, 200, serialize(row(id), user.role));
  }

  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, (request, response) => {
    handle(request, response).catch(problem => {
      if (response.headersSent) return response.destroy();
      const invalid = problem instanceof SyntaxError || ['Solicitud demasiado grande.', 'Se requiere un objeto JSON.'].includes(problem.message);
      if (!invalid) console.error(problem);
      error(response, invalid ? 400 : 500, invalid ? 'Solicitud inválida.' : 'No se pudo completar la operación.');
    });
  });
  server.on('close', () => db?.close());
  return server;
}

if (import.meta.main) {
  const accounts = JSON.parse(process.env.PANEL_ACCOUNTS ?? '[]');
  if (!Array.isArray(accounts) || (process.env.PANEL_ACCOUNTS && !accounts.length)) throw new Error('PANEL_ACCOUNTS debe incluir al menos una cuenta.');
  const server = await createPanel({
    accounts, database: process.env.PANEL_DB ?? 'data/panel.db', secureCookie: process.env.PANEL_SECURE_COOKIE === '1',
  });
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? '127.0.0.1';
  server.listen(port, host, () => console.log('Oficio · http://' + host + ':' + server.address().port));
}
