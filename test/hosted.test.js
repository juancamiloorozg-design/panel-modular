import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createHostedOffice } from '../server-hosted.js';

const origin = 'https://pilot.example';
const owner = '48bac73b-76fe-42c3-a3a3-1c9909e569fd';
const token = 'header.body.signature_with_enough_characters';

test('valida el origen, usa Auth y restringe la API pública a datos publicados', async () => {
  const stored = new Map();
  let lastActor;
  const auth = { id: owner, email: 'dueño@example.com', email_confirmed_at: '2026-11-27' };
  const reply = (data, status = 200) => Response.json(data, { status });
  const server = createHostedOffice({
    origin, supabaseUrl: 'https://provider.example', publicKey: 'public-for-test',
    serviceKey: 'sb_secret_for_test', pilotEmails: ['dueño@example.com'],
    fetcher: async (url, options) => {
      const path = url.pathname;
      const body = options.body ? JSON.parse(options.body) : {};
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

  const signup = { email: auth.email, password: 'un-password-valido' };
  assert.equal((await request('/api/login', { method: 'POST', data: signup, source: 'https://other.example' })).status, 403);
  assert.equal((await request('/api/business', { method: 'POST', data: { name: 'Taller', template: 'taller' } })).status, 401);
  const login = await request('/api/login', { method: 'POST', data: signup });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { role: 'admin', businesses: [] });
  assert.match(login.headers.get('set-cookie'), /^__Host-oficio=.*HttpOnly; SameSite=Strict; Path=\/; Max-Age=3600; Secure$/);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const created = await request('/api/business', { method: 'POST', data: { name: 'Taller', template: 'taller' }, cookie });
  assert.equal(created.status, 201);
  assert.equal(lastActor, owner);
  const business = await created.json();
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
});
