import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createPanel } from '../server.js';
import { backup, DatabaseSync } from 'node:sqlite';
import { businessDraftIssues, businessShareText, newBusiness } from '../public/model.js';

test('valida el alta y compone un resumen que solo incluye el catálogo activo y el contacto del negocio', () => {
  assert.deepEqual(businessDraftIssues('   ', 'constructor'), {
    name: 'Escribe un nombre para tu negocio.',
    template: 'Elige una plantilla o selecciona «Empezar desde cero».',
  });
  assert.deepEqual(businessDraftIssues(' Estudio Norte ', 'servicios'), {});
  const business = newBusiness('estudio', 'Estudio Norte', 'servicios');
  business.catalog = [{ name: 'Diseño\n de marca', active: true }, { name: 'Servicio interno', active: false }];
  business.phone = '+57 300 123 4567';
  business.email = 'hola@estudio.example';
  business.siteUrl = 'https://estudio.example';
  business.website = { key: 'clave-que-no-se-comparte' };
  assert.equal(businessShareText(business), [
    'Estudio Norte', '', 'Servicios', '• Diseño de marca', '', 'Teléfono / WhatsApp: +57 300 123 4567',
    'Correo: hola@estudio.example', 'Sitio web: https://estudio.example',
  ].join('\n'));
  business.modules.catalog = false;
  assert.doesNotMatch(businessShareText(business), /Diseño|clave-que-no-se-comparte/);
});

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

async function getBusiness(app, cookie, id) {
  const session = await app.request('/api/session', { cookie });
  return (await session.json()).businesses.find(business => business.id === id);
}

function update(app, business, section, cookie, changes) {
  return app.request('/api/business/' + business.id + '/' + section, {
    method: 'PUT', cookie, body: { data: { ...business, ...changes }, version: business.version },
  });
}

test('instala un negocio de pago único con /admin y recupera su catálogo desde un respaldo', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'oficio-instalacion-'));
  const database = join(folder, 'cliente.sqlite');
  const snapshot = join(folder, 'respaldo.sqlite');
  const publicOrigin = 'https://www.cliente.example';
  const options = { database, publicOrigin, mountAdmin: true, singleBusiness: true, secureCookie: true };
  const installer = fileURLToPath(new URL('../scripts/oficio-instalar.js', import.meta.url));
  const install = () => spawnSync(process.execPath, [installer, 'Negocio de prueba', 'dueno', 'tienda'], {
    env: { ...process.env, PANEL_DB: database, PANEL_ADMIN_PASSWORD: password }, encoding: 'utf8',
  });
  let app;
  try {
    await assert.rejects(start(options), /Primero inicializa/);
    const result = install();
    assert.equal(result.status, 0, result.stderr);
    assert.match(install().stderr, /ya contiene un archivo/);
    app = await start(options);
    assert.equal((await app.request('/')).status, 404);
    assert.equal((await app.request('/api/session')).status, 404);
    assert.equal((await app.request('/admin')).headers.get('location'), '/admin/');
    const home = await app.request('/admin/');
    assert.match(await home.text(), /name="panel-installation" content="single"/);
    const credentials = { user: 'dueno', password };
    assert.equal((await app.request('/admin/api/login', {
      method: 'POST', body: credentials, headers: { origin: 'https://otro.example' },
    })).status, 415);
    const logged = await app.request('/admin/api/login', {
      method: 'POST', body: credentials, headers: { origin: publicOrigin },
    });
    assert.equal(logged.status, 200);
    const cookieHeader = logged.headers.get('set-cookie');
    assert.match(cookieHeader, /Path=\/admin\/; HttpOnly; SameSite=Strict;.*Secure/);
    const cookie = cookieHeader.split(';')[0];
    const { businesses } = await logged.json();
    assert.equal(businesses.length, 1);
    const [business] = businesses;
    assert.equal(business.name, 'Negocio de prueba');
    assert.equal(business.expires_at, null);
    assert.equal((await app.request('/admin/api/business', {
      method: 'POST', body: { name: 'Otro', template: 'tienda' }, cookie, headers: { origin: publicOrigin },
    })).status, 403);

    const route = '/admin/api/business/' + business.id;
    const changed = await app.request(route + '/catalog', {
      method: 'PUT', cookie, headers: { origin: publicOrigin },
      body: { version: business.version, data: { catalog: [
        { id: 'c1', name: 'Pan', detail: 'Panadería', extra: '', value: 5500, active: true },
      ] } },
    });
    assert.equal(changed.status, 200);
    const { version } = await changed.json();
    const published = await app.request(route + '/website', {
      method: 'PUT', cookie, headers: { origin: publicOrigin },
      body: { version, data: { publish: true, headline: '', intro: '', layout: 'cards', catalog: true, offers: false, branches: false, customFields: false } },
    });
    assert.equal(published.status, 200);
    const publicPath = '/api/public/website/' + (await published.json()).website.key;
    const source = new DatabaseSync(database, { readOnly: true });
    try { await backup(source, snapshot); } finally { source.close(); }
    await app.close();
    app = undefined;
    app = await start({ ...options, database: snapshot });
    assert.equal((await (await app.request(publicPath)).json()).catalog.items[0].price, 5500);
    const restored = await app.request('/admin/api/login', { method: 'POST', body: credentials, headers: { origin: publicOrigin } });
    assert.equal(restored.status, 200);
    assert.equal((await restored.json()).businesses[0].id, business.id);
  } finally {
    await app?.close();
    await rm(folder, { recursive: true, force: true });
  }
});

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

test('responde 404 si SQLite no encuentra un negocio asignado a la cuenta', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'panel-negocio-ausente-'));
  const database = join(folder, 'panel.db');
  let app;
  try {
    app = await start({ accounts, database });
    const admin = await login(app, 'admin');
    const market = admin.businesses.find(business => business.id === 'mercado');
    assert.ok(market);

    const db = new DatabaseSync(database);
    try {
      db.exec('PRAGMA foreign_keys = OFF');
      assert.equal(db.prepare('DELETE FROM businesses WHERE id = ?').run(market.id).changes, 1);
    } finally {
      db.close();
    }

    const missing = { error: 'Negocio no encontrado.' };
    const saving = await update(app, market, 'settings', admin.cookie, { name: 'Mercado actualizado' });
    assert.equal(saving.status, 404);
    assert.deepEqual(await saving.json(), missing);

    const session = await app.request('/api/session', { cookie: admin.cookie });
    assert.equal(session.status, 404);
    assert.deepEqual(await session.json(), missing);

    const signingIn = await app.request('/api/login', { method: 'POST', body: { user: 'admin', password } });
    assert.equal(signingIn.status, 404);
    assert.deepEqual(await signingIn.json(), missing);
    assert.equal(signingIn.headers.get('set-cookie'), null);
  } finally {
    if (app) await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('migra SQLite, conserva las cuentas al reiniciar y limita la edición por membresía y suscripción', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'oficio-suscripcion-'));
  const database = join(folder, 'panel.db');
  let app;
  let db;
  try {
    db = new DatabaseSync(database);
    db.exec(`
      CREATE TABLE businesses (id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL);
      CREATE TABLE business_owners (business_id TEXT PRIMARY KEY, username TEXT NOT NULL);
    `);
    const legacy = newBusiness('taller-anterior', 'Taller anterior', 'taller');
    legacy.website = { headline: 'Taller anterior', intro: '', layout: 'cards', catalog: true,
      offers: false, branches: false, customFields: false, key: 'a'.repeat(48) };
    db.prepare('INSERT INTO businesses VALUES (?, ?, 7)').run(legacy.id, JSON.stringify(legacy));
    db.prepare('INSERT INTO business_owners VALUES (?, ?)').run(legacy.id, 'admin');
    db.close();
    db = null;

    app = await start({ accounts, database });
    const initial = await login(app, 'admin');
    assert.ok(initial.businesses.some(business => business.id === legacy.id && business.version === 7));
    await app.close();
    app = null;

    app = await start({ database });
    const admin = await login(app, 'admin');
    const workshop = admin.businesses.find(business => business.id === legacy.id);
    const market = admin.businesses.find(business => business.id === 'mercado');
    assert.equal(workshop.status, 'active');
    assert.equal(workshop.plan, 'demo');
    assert.equal(workshop.accessRole, 'admin');

    db = new DatabaseSync(database);
    db.prepare('UPDATE business_members SET role = ? WHERE user = ? AND business_id = ?').run('reader', 'admin', market.id);
    const readOnlyByRole = await getBusiness(app, admin.cookie, market.id);
    assert.equal(readOnlyByRole.accessRole, 'reader');
    assert.equal((await update(app, market, 'catalog', admin.cookie, { catalog: [] })).status, 403);

    const updateSubscription = db.prepare('UPDATE businesses SET plan = ?, status = ?, expires_at = ? WHERE id = ?');
    const inactive = { error: 'La suscripción de este negocio está inactiva o vencida.' };
    for (const [status, date, state] of [['suspended', null, 'suspended'], ['active', '2000-01-01T00:00:00Z', 'expired']]) {
      updateSubscription.run('pro', status, date, workshop.id);
      const current = await getBusiness(app, admin.cookie, workshop.id);
      assert.equal(current.plan, 'pro');
      assert.equal(current.status, status);
      assert.equal(current.expires_at, date);
      assert.equal(current.subscription_state, state);
      assert.equal(current.version, 7);
      for (const [section, changes] of [['settings', { name: 'Bloqueado' }], ['catalog', { catalog: [] }]]) {
        const blocked = await update(app, current, section, admin.cookie, changes);
        assert.equal(blocked.status, 403);
        assert.deepEqual(await blocked.json(), inactive);
      }
      const publication = await app.request('/api/business/' + workshop.id + '/website', {
        method: 'PUT', cookie: admin.cookie, body: { data: { ...legacy.website, publish: false }, version: current.version },
      });
      assert.equal(publication.status, 403);
      assert.deepEqual(await publication.json(), inactive);
      const publicCatalog = await app.request('/api/public/website/' + legacy.website.key);
      assert.equal(publicCatalog.status, 200);
      const publicData = await publicCatalog.json();
      assert.equal(publicData.headline, legacy.website.headline);
      assert.equal(publicData.plan, undefined);
    }

    updateSubscription.run('basic', 'active', '2999-01-01T00:00:00Z', workshop.id);
    const restored = await update(app, workshop, 'settings', admin.cookie, { name: 'Taller reactivado', plan: 'pro' });
    assert.equal(restored.status, 200);
    const saved = await restored.json();
    assert.equal(saved.name, 'Taller reactivado');
    assert.equal(saved.plan, 'basic');
    assert.equal(saved.version, 8);
  } finally {
    db?.close();
    if (app) await app.close();
    await rm(folder, { recursive: true, force: true });
  }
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
    assert.equal((await update(app, market, 'settings', admin.cookie, { siteUrl: 'http://mercado.example' })).status, 422);

    const config = await update(app, market, 'settings', admin.cookie, {
      name: 'Mercado de prueba', catalogLabel: 'Artículos', color: '#059669', fieldTwo: 'Material', siteUrl: 'https://mercado.example',
      modules: { ...market.modules, offers: false }, catalog: [],
    });
    assert.equal(config.status, 200);
    const changed = await config.json();
    assert.equal(changed.catalog.length, market.catalog.length);
    assert.equal(changed.siteUrl, 'https://mercado.example');
    assert.equal(changed.color, '#059669');
    assert.equal((await update(app, market, 'catalog', admin.cookie, { catalog: [] })).status, 409);
    assert.equal((await update(app, changed, 'offers', admin.cookie, { offers: [] })).status, 409);
    const catalog = await update(app, changed, 'catalog', editor.cookie, {
      catalog: [{ ...market.catalog[0], extraTwo: 'Vidrio', unexpected: 'Descartar' }],
    });
    assert.equal(catalog.status, 200);
    const updated = (await catalog.json()).catalog[0];
    assert.equal(updated.extraTwo, 'Vidrio');
    assert.equal(updated.unexpected, undefined);

    const configured = await update(app, workshop, 'catalog', admin.cookie, {
      catalog: [
        { id: 'c1', name: 'Cambio de aceite', detail: 'Mantenimiento', value: 80000, active: true, extra: '40 min' },
        { id: 'c2', name: 'Servicio interno', detail: '', value: 1000, active: false, extra: '' },
      ],
    });
    assert.equal(configured.status, 200);
    const withCatalog = await configured.json();
    const website = { headline: 'Taller del centro', intro: 'Agenda tu mantenimiento', layout: 'cards',
      catalog: true, offers: false, branches: false, customFields: false, publish: true };
    const publish = (business, cookie, config) => app.request('/api/business/' + business.id + '/website', {
      method: 'PUT', cookie, body: { data: config, version: business.version },
    });
    assert.equal((await publish(changed, editor.cookie, website)).status, 403);
    assert.equal((await publish(withCatalog, '', website)).status, 401);
    assert.equal((await publish(withCatalog, admin.cookie, { ...website, layout: 'invalid' })).status, 422);
    const savedSite = await publish(withCatalog, admin.cookie, website);
    assert.equal(savedSite.status, 200);
    const published = await savedSite.json();
    const path = '/api/public/website/' + published.website.key;
    const publicResult = await app.request(path, { headers: { origin: 'https://cliente.example' } });
    assert.equal(publicResult.status, 200);
    assert.equal(publicResult.headers.get('access-control-allow-origin'), '*');
    assert.equal(publicResult.headers.get('cache-control'), 'no-store');
    const publicData = await publicResult.json();
    assert.equal(publicData.headline, website.headline);
    assert.deepEqual(publicData.catalog.items, [{ name: 'Cambio de aceite', category: 'Mantenimiento', price: 80000, fields: [] }]);
    assert.equal(publicData.branches, null);
    assert.equal(publicData.email, undefined);
    assert.equal(publicData.website, undefined);

    const visibleMarket = await publish(await getBusiness(app, admin.cookie, market.id), admin.cookie, website);
    assert.equal(visibleMarket.status, 200);
    const marketForEditor = await getBusiness(app, editor.cookie, market.id);
    assert.equal(marketForEditor.website, undefined);
    const editorEdit = await update(app, marketForEditor, 'catalog', editor.cookie, { catalog: marketForEditor.catalog });
    assert.equal(editorEdit.status, 200);
    assert.equal((await editorEdit.json()).website, undefined);
    const revoked = await publish(published, admin.cookie, { ...website, publish: false });
    assert.equal(revoked.status, 200);
    assert.equal((await app.request(path)).status, 404);
    const republished = await publish(await revoked.json(), admin.cookie, { ...website, publish: true });
    assert.equal(republished.status, 200);
    assert.notEqual((await republished.json()).website.key, published.website.key);

    await app.request('/api/logout', { method: 'POST', cookie: reader.cookie });
    const loggedOut = await app.request('/api/session', { cookie: reader.cookie });
    assert.equal((await loggedOut.json()).role, '');

    await app.close();
    app = null;
    app = await start({ accounts, database });
    const afterRestart = await login(app, 'admin');
    assert.equal(afterRestart.businesses[0].name, 'Mercado de prueba');
    assert.equal(afterRestart.businesses[0].color, '#059669');
    assert.equal(afterRestart.businesses[0].catalog.length, 1);
    assert.equal(afterRestart.businesses[1].name, barber.name);
    assert.equal(afterRestart.businesses[2].id, workshop.id);
    assert.equal(afterRestart.businesses[0].catalog[0].extraTwo, 'Vidrio');
  } finally {
    if (app) await app.close();
    await rm(folder, { recursive: true, force: true });
  }
});
