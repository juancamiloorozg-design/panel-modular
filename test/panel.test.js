import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createPanel } from '../server.js';

const password = 'clave-de-prueba-local';
const accounts = [
  { user: 'admin', password, role: 'admin', businesses: ['mercado', 'barberia'] },
  { user: 'editor', password, role: 'editor', businesses: ['mercado'] },
  { user: 'lector', password, role: 'reader', businesses: ['barberia'] },
];

async function start(options) {
  const server = await createPanel(options);
  return {
    request(path, { method = 'GET', cookie = '', body, headers: extraHeaders } = {}) {
      // Exercise the real handler in-process, including on hosts that block sockets.
      const request = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), {
        url: path, method, headers: { 'content-type': 'application/json', cookie, host: 'localhost', ...extraHeaders }, socket: { remoteAddress: '127.0.0.1' },
      });
      return new Promise((resolve, reject) => {
        const headers = new Headers();
        server.emit('request', request, {
          status: 200,
          setHeader: (key, value) => headers.set(key, value),
          writeHead(status, fields) {
            this.status = status;
            this.headersSent = true;
            for (const [key, value] of Object.entries(fields)) headers.set(key, value);
          },
          end(content) { resolve(new Response(content, { status: this.status, headers })); },
          destroy: () => reject(new Error('La respuesta se cerró antes de completarse.')),
        });
      });
    },
    close: () => server.emit('close'),
  };
}

async function login(app, user) {
  const response = await app.request('/api/login', { method: 'POST', body: { user, password } });
  assert.equal(response.status, 200);
  const header = response.headers.get('set-cookie');
  assert.match(header, /HttpOnly.*SameSite=Strict/);
  return { cookie: header.split(';')[0], ...(await response.json()) };
}

function update(app, business, section, cookie, changes) {
  return app.request('/api/business/' + business.id + '/' + section, {
    method: 'PUT', cookie, body: { data: { ...business, ...changes }, version: business.version },
  });
}

test('sirve la demo y sus recursos sin exponer la API', async () => {
  const app = await start();
  try {
    const page = await app.request('/');
    assert.equal(page.status, 200);
    assert.doesNotMatch(await page.text(), /name="panel-server"/);
    assert.match((await app.request('/app.js')).headers.get('content-type'), /text\/javascript/);
    assert.equal((await app.request('/api/session')).status, 404);
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
  } finally { await app.close(); }
});

test('protege espacios y roles, valida cambios y los persiste en SQLite', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'panel-modular-'));
  const database = join(folder, 'panel.db');
  let app = await start({ accounts, database });
  try {
    const guest = await app.request('/api/session');
    assert.deepEqual(await guest.json(), { role: '', businesses: [] });

    const admin = await login(app, 'admin');
    const editor = await login(app, 'editor');
    const reader = await login(app, 'lector');
    const [market, barber] = admin.businesses;
    const create = (cookie, body, headers) => app.request('/api/business', { method: 'POST', cookie, body, headers });
    assert.equal((await create('', { name: 'Taller', template: 'taller' })).status, 401);
    assert.equal((await create(editor.cookie, { name: 'Taller', template: 'taller' })).status, 403);
    assert.equal((await create(admin.cookie, { name: 'Taller', template: 'taller' }, { origin: 'https://otro.example' })).status, 415);
    assert.equal((await create(admin.cookie, { name: 'Taller', template: 'constructor' })).status, 422);
    const created = await create(admin.cookie, { name: 'Taller', template: 'taller' }, { origin: 'http://localhost' });
    assert.equal(created.status, 201);
    const workshop = await created.json();
    assert.equal(workshop.catalogLabel, 'Servicios');
    assert.equal((await update(app, workshop, 'catalog', editor.cookie, { catalog: [] })).status, 403);
    assert.deepEqual(editor.businesses.map(item => item.id), ['mercado']);
    assert.deepEqual(reader.businesses.map(item => item.id), ['barberia']);

    assert.equal((await update(app, market, 'settings', editor.cookie, { name: 'Cambio' })).status, 403);
    assert.equal((await update(app, barber, 'catalog', editor.cookie, { catalog: [] })).status, 403);
    assert.equal((await update(app, barber, 'catalog', reader.cookie, { catalog: [] })).status, 403);
    assert.equal((await update(app, market, 'catalog', '', { catalog: [] })).status, 401);
    assert.equal((await update(app, market, 'settings', admin.cookie, { name: '  ' })).status, 422);

    const config = await update(app, market, 'settings', admin.cookie, {
      name: 'Mercado de prueba', catalogLabel: 'Artículos', color: '#aa2299', fieldTwo: 'Material',
      modules: { ...market.modules, offers: false }, catalog: [],
    });
    assert.equal(config.status, 200);
    const changed = await config.json();
    assert.equal(changed.catalog.length, market.catalog.length);
    assert.equal((await update(app, market, 'catalog', admin.cookie, { catalog: [] })).status, 409);
    assert.equal((await update(app, changed, 'offers', admin.cookie, { offers: [] })).status, 409);
    const catalog = await update(app, changed, 'catalog', editor.cookie, {
      catalog: [{ ...market.catalog[0], extraTwo: 'Vidrio', unexpected: 'Descartar' }],
    });
    assert.equal(catalog.status, 200);
    const updated = (await catalog.json()).catalog[0];
    assert.equal(updated.extraTwo, 'Vidrio');
    assert.equal(updated.unexpected, undefined);

    await app.request('/api/logout', { method: 'POST', cookie: reader.cookie });
    const loggedOut = await app.request('/api/session', { cookie: reader.cookie });
    assert.equal((await loggedOut.json()).role, '');

    await app.close();
    app = null;
    app = await start({ accounts, database });
    const afterRestart = await login(app, 'admin');
    assert.equal(afterRestart.businesses[0].name, 'Mercado de prueba');
    assert.equal(afterRestart.businesses[0].catalog.length, 1);
    assert.equal(afterRestart.businesses[1].name, barber.name);
    assert.equal(afterRestart.businesses[2].id, workshop.id);
    assert.equal(afterRestart.businesses[0].catalog[0].extraTwo, 'Vidrio');
  } finally {
    if (app) await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});
