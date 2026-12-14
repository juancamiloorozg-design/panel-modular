import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { createHostedOffice } from '../server-hosted.js';
import { createStore } from '../public/store.js';

const origin = 'https://pilot.example';
const owner = '48bac73b-76fe-42c3-a3a3-1c9909e569fd';
const token = 'header.body.signature_with_enough_characters';

test('valida Auth, sirve la interfaz actual y conserva la publicación y el catálogo', async t => {
  const stored = new Map();
  let lastActor;
  let recoveryChallenge;
  const auth = { id: owner, email: 'dueño@example.com', email_confirmed_at: '2026-11-27' };
  const reply = (data, status = 200) => Response.json(data, { status });
  const server = createHostedOffice({
    origin, supabaseUrl: 'https://provider.example', publicKey: 'public-for-test',
    serviceKey: 'sb_secret_for_test', pilotEmails: ['dueño@example.com'],
    websiteScanner: async url => ({ ok: true, detected: { name: 'Comercio de prueba', contact: { website: url } } }),
    fetcher: async (url, options) => {
      const path = url.pathname;
      const body = options.body ? JSON.parse(options.body) : {};
      if (path === '/auth/v1/recover') {
        assert.equal(body.code_challenge_method, 's256');
        recoveryChallenge = body.code_challenge;
        return reply({});
      }
      if (path === '/auth/v1/token' && url.searchParams.get('grant_type') === 'pkce') {
        assert.equal(body.auth_code, '9a88af09-5de4-420f-b073-673f579cbe3e');
        assert.equal(recoveryChallenge, createHash('sha256').update(body.code_verifier).digest('base64url'));
        return reply({ user: auth, access_token: token });
      }
      if (path === '/auth/v1/user' && options.method === 'PUT') {
        assert.equal(options.headers.Authorization, 'Bearer ' + token);
        assert.equal(body.password, 'contraseña-nueva-para-prueba');
        return reply(auth);
      }
      if (path === '/auth/v1/token') return reply({ user: auth, access_token: token, expires_in: 3600 });
      if (path === '/auth/v1/user') return options.headers.Authorization === 'Bearer ' + token ? reply(auth) : reply({}, 401);
      assert.equal(options.headers.apikey, 'sb_secret_for_test');
      if (path.endsWith('/oficio_create')) {
        lastActor = body.p_actor;
        stored.set(body.p_id, { ...body.p_data, version: 1, accessRole: 'admin' });
        return reply(201);
      }
      if (path.endsWith('/oficio_list')) return reply(body.p_actor === auth.id ? [...stored.values()] : []);
      if (path.endsWith('/oficio_update')) {
        const previous = stored.get(body.p_id);
        stored.set(body.p_id, { ...body.p_data, version: previous.version + 1, accessRole: 'admin',
          website: { ...body.p_data.website, key: body.p_key } });
        return reply(200);
      }
      if (path.endsWith('/oficio_public')) return reply([...stored.values()].find(item => item.website?.key === body.p_key) ?? null);
      throw Error('Ruta inesperada');
    },
  });

  function request(path, { method = 'GET', data, cookie = '', source = origin } = {}) {
    const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []), {
      url: path, method, headers: { origin: source, cookie, 'content-type': 'application/json' },
    });
    return new Promise(resolve => {
      const headers = new Headers();
      server.emit('request', req, {
        headersSent: false,
        setHeader(key, value) { headers.set(key, value); },
        writeHead(status, fields) {
          this.status = status;
          this.headersSent = true;
          for (const [key, value] of Object.entries(fields)) headers.set(key, value);
        },
        end(body) { resolve(new Response(body, { status: this.status, headers })); },
      });
    });
  }

  const home = await request('/');
  assert.match(await home.text(), /name="panel-server" content="hosted"/);
  for (const path of ['/app.js', '/store.js', '/catalog-csv.js', '/qr.js', '/oficio-favicon.svg', '/oficio-marca-clara.svg', '/oficio-marca-oscura.svg']) {
    assert.equal((await request(path)).status, 200, path);
  }

  const signup = { email: auth.email, password: 'un-password-valido' };
  assert.equal((await request('/api/login', { method: 'POST', data: signup, source: 'https://other.example' })).status, 403);
  assert.equal((await request('/api/business', { method: 'POST', data: { name: 'Taller', template: 'taller' } })).status, 401);
  const resetData = { token: '9a88af09-5de4-420f-b073-673f579cbe3e', pkce: true, password: 'contraseña-nueva-para-prueba' };
  assert.equal((await request('/api/reset', { method: 'POST', data: resetData })).status, 400);
  const recovery = await request('/api/recover', { method: 'POST', data: { email: auth.email } });
  assert.equal(recovery.status, 200);
  const verifierCookie = recovery.headers.get('set-cookie');
  assert.match(verifierCookie, /^__Host-oficio-recovery=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=1800; Secure$/);
  const reset = await request('/api/reset', {
    method: 'POST', data: resetData, cookie: verifierCookie.split(';')[0],
  });
  assert.equal(reset.status, 200);
  assert.match(reset.headers.get('set-cookie'), /__Host-oficio-recovery=;.*Max-Age=0/);
  const login = await request('/api/login', { method: 'POST', data: signup });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { role: 'admin', businesses: [] });
  assert.match(login.headers.get('set-cookie'), /^__Host-oficio=.*HttpOnly; SameSite=Strict; Path=\/; Max-Age=3600; Secure$/);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const created = await request('/api/business', { method: 'POST', data: { name: 'Taller', template: 'taller' }, cookie });
  assert.equal(created.status, 201);
  assert.equal(lastActor, owner);
  const business = await created.json();
  const scanRoute = '/api/business/' + business.id + '/scan-website';
  const scanData = { url: 'https://comercio.example/' };
  assert.equal((await request(scanRoute, { method: 'POST', data: scanData })).status, 401);
  assert.equal((await request('/api/business/00000000-0000-0000-0000-000000000000/scan-website', {
    method: 'POST', data: scanData, cookie,
  })).status, 403);
  const scan = await request(scanRoute, { method: 'POST', data: scanData, cookie });
  assert.equal(scan.status, 200);
  assert.equal((await scan.json()).detected.name, 'Comercio de prueba');
  const preCreate = await request('/api/business/scan-website', { method: 'POST', data: scanData, cookie });
  assert.equal(preCreate.status, 200);

  assert.equal((await request('/api/business/00000000-0000-0000-0000-000000000000/settings', {
    method: 'PUT', cookie, data: { version: 1, data: {} },
  })).status, 403);
  const updatePath = '/api/business/' + business.id + '/website';
  const appearance = { headline: 'Taller público', intro: '', layout: 'cards', catalog: true,
    branches: false, offers: false, customFields: false, publish: true };
  const publish = await request(updatePath, { method: 'PUT', cookie, data: { version: 1, data: appearance } });
  assert.equal(publish.status, 200);
  const published = await publish.json();
  const publicPath = '/api/public/website/' + published.website.key;
  const publicly = await request(publicPath, { source: 'https://client.example' });
  assert.equal(publicly.status, 200);
  assert.equal(publicly.headers.get('access-control-allow-origin'), '*');
  const content = await publicly.json();
  assert.equal(content.headline, 'Taller público');
  assert.equal(content.email, undefined);
  assert.equal(content.website, undefined);
  assert.equal((await request(updatePath, { method: 'PUT', cookie, data: { version: 2, data: { ...appearance, publish: false } } })).status, 200);
  assert.equal((await request(publicPath)).status, 404);

  t.mock.method(globalThis, 'fetch', (path, options) => request(path.replace(/^\./, ''), {
    cookie, method: options.method, data: options.body ? JSON.parse(options.body) : undefined,
  }));
  const store = createStore('hosted');
  await store.load();
  assert.equal(store.subscription, null);
  assert.equal((await store.importCatalog('nombre,categoria,precio,estado\nRevisión,Servicios,45000,activo',
    business.id, store.current().version)).count, 1);
  await store.load();
  assert.equal(store.current().catalog[0].value, 45000);
  await store.saveBusiness({ ...store.current(), headerStyle: 'brand', color: '#e30613' }, 'settings');
  await store.load();
  assert.equal(store.current().headerStyle, 'brand');
  assert.equal(store.current().color, '#e30613');
  const invalidStyle = await request('/api/business/' + business.id + '/settings', {
    method: 'PUT', cookie, data: { version: store.current().version, data: { headerStyle: 'unknown' } },
  });
  assert.equal(invalidStyle.status, 422);
});
