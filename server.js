import { createServer } from 'node:http';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { access, seed, validateBusiness } from './public/model.js';

const derive = promisify(scrypt);
const roles = ['admin', 'editor', 'reader'];
const catalogSettings = ['name', 'industry', 'color', 'logo', 'email', 'phone', 'catalogLabel', 'fieldLabel', 'modules'];
const cookieName = 'panel_session';
const lifetime = 8 * 60 * 60 * 1000;

export async function createPanel({ database = 'data/panel.db', accounts = [], secureCookie = false } = {}) {
  const users = new Map();
  for (const account of accounts) {
    const { user, password, role, businesses } = account;
    if (typeof user !== 'string' || !user.trim() || typeof password !== 'string' || password.length < 12 ||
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
  ]);
  const assets = new Map([...files].map(([url, [name, mime]]) => {
    let body = readFileSync(new URL('./public/' + name, import.meta.url), 'utf8');
    if (mime === 'text/html' && !demo) body = body.replace('<head>', '<head><meta name="panel-server" content="true">');
    return [url, { body, mime }];
  }));

  let db;
  if (!demo) {
    if (database !== ':memory:') mkdirSync(dirname(resolve(database)), { recursive: true });
    db = new DatabaseSync(database);
    db.exec('PRAGMA busy_timeout = 5000; CREATE TABLE IF NOT EXISTS businesses (id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL)');
    const insert = db.prepare('INSERT OR IGNORE INTO businesses (id, data, version) VALUES (?, ?, 1)');
    for (const business of seed) insert.run(business.id, JSON.stringify(business));
  }

  const sessions = new Map();
  const attempts = new Map();
  const dummySalt = randomBytes(16);
  const row = id => db.prepare('SELECT data, version FROM businesses WHERE id = ?').get(id);
  const serialize = record => ({ ...JSON.parse(record.data), version: record.version });
  const view = user => user ? { role: user.role, businesses: [...user.businesses].map(id => serialize(row(id))) } :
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
      if (bytes > 2 * 1024 * 1024) throw new Error('Solicitud demasiado grande.');
      chunks.push(chunk);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Se requiere un objeto JSON.');
    return payload;
  }

  async function handle(request, response) {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    response.setHeader('Referrer-Policy', 'no-referrer');
    const path = new URL(request.url, 'http://localhost').pathname;
    const { method } = request;
    if (assets.has(path) && method === 'GET') {
      const { body, mime } = assets.get(path);
      response.writeHead(200, { 'Content-Type': mime + '; charset=utf-8', 'Cache-Control': 'no-cache' });
      return response.end(body);
    }
    if (demo || !path.startsWith('/api/')) return error(response, 404, 'Ruta desconocida.');
    if (method !== 'GET' && (request.headers['sec-fetch-site'] === 'cross-site' ||
        !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? ''))) {
      return error(response, 415, 'La solicitud requiere JSON del mismo sitio.');
    }

    const now = Date.now();
    for (const [key, session] of sessions) if (session.until <= now) sessions.delete(key);
    const token = tokenOf(request);
    const session = sessions.get(token);
    const user = users.get(session?.user);
    if (path === '/api/session' && method === 'GET') return send(response, 200, view(user));

    if (path === '/api/login' && method === 'POST') {
      const ip = request.socket.remoteAddress;
      for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
      const attempt = attempts.get(ip) ?? { count: 0, until: now + 15 * 60 * 1000 };
      if (attempt.count >= 15) return error(response, 429, 'Demasiados intentos. Vuelve a intentar en unos minutos.');
      attempt.count++;
      attempts.set(ip, attempt);
      const { user: name, password } = await readBody(request);
      const account = users.get(name);
      if (typeof password !== 'string' || password.length > 256) return error(response, 401, 'Usuario o contraseña incorrectos.');
      const hash = await derive(password, account?.salt ?? dummySalt, 64);
      if (!account || !timingSafeEqual(hash, account.hash)) return error(response, 401, 'Usuario o contraseña incorrectos.');
      attempts.delete(ip);
      sessions.delete(token);
      const fresh = randomBytes(32).toString('hex');
      sessions.set(fresh, { user: name, until: now + lifetime });
      return send(response, 200, view(account), { 'Set-Cookie': cookie(fresh, lifetime / 1000) });
    }

    if (path === '/api/logout' && method === 'POST') {
      sessions.delete(token);
      return send(response, 200, {}, { 'Set-Cookie': cookie('', 0) });
    }

    const target = path.match(/^\/api\/business\/([a-z]+)\/(settings|catalog|offers|branches)$/);
    if (!target || method !== 'PUT') return error(response, 404, 'Ruta desconocida.');
    if (!user) return error(response, 401, 'Inicia sesión de nuevo.');
    const [, id, section] = target;
    if (!user.businesses.has(id) || !access(user.role, section)) return error(response, 403, 'Tu perfil no tiene acceso a este cambio.');
    const { data, version } = await readBody(request);
    const current = serialize(row(id));
    if (current.version !== version) return error(response, 409, 'Otro cambio se guardó primero. Actualiza la página y vuelve a intentarlo.');
    if (section !== 'settings' && !current.modules[section]) return error(response, 409, 'Activa este módulo antes de editarlo.');
    const fields = section === 'settings' ? catalogSettings : [section];
    const update = { ...current, ...Object.fromEntries(fields.map(key => [key, data?.[key]])) };
    delete update.version;
    if (!validateBusiness(update, id)) return error(response, 422, 'Revisa los datos antes de guardar.');
    const result = db.prepare('UPDATE businesses SET data = ?, version = version + 1 WHERE id = ? AND version = ?')
      .run(JSON.stringify(update), id, version);
    if (!result.changes) return error(response, 409, 'Otro cambio se guardó primero. Actualiza la página.');
    return send(response, 200, { ...update, version: version + 1 });
  }

  const server = createServer((request, response) => {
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
  server.listen(port, host, () => console.log('Panel Modular · http://' + host + ':' + server.address().port));
}
