import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { parseCatalogCsv } from '../public/catalog-csv.js';
import { brandPalettes, seed } from '../public/model.js';
import { encodeQr } from '../public/qr.js';
import { createStore, inactiveSubscription } from '../public/store.js';

test('lee CSV con encabezado, acentos, comillas y validación por fila', () => {
  const rows = parseCatalogCsv('\uFEFF\r\nnombre;categoría;precio;estado\r\n"Corte, barba";Servicios;45000;activo\r\nOtro;;0;inactivo');
  assert.deepEqual(rows.map(({ name, detail, value, active }) => [name, detail, value, active]), [
    ['Corte, barba', 'Servicios', 45000, true], ['Otro', '', 0, false],
  ]);
  assert.equal(parseCatalogCsv('"Café ""Norte""",Bebidas,2000,activo')[0].name, 'Café "Norte"');
  assert.throws(() => parseCatalogCsv('nombre,categoria,precio,estado\nConsulta,Servicios,12.50,activo'), /Fila 2.*precio entero/);
  assert.throws(() => parseCatalogCsv('Consulta,Servicios,100,pendiente'), /estado debe ser/);
  assert.throws(() => parseCatalogCsv('"Consulta,Servicios,100,activo'), /comillas sin cerrar/);
});

test('guarda el color y el lote CSV únicamente en el negocio de demostración seleccionado', async t => {
  const memory = new Map();
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, value),
  } });
  t.after(() => {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
  });
  const demo = createStore();
  await demo.load();
  const color = brandPalettes.find(([, name]) => name === 'Cobalto')[0];
  await demo.saveBusiness({ ...demo.current(), color }, 'settings');
  const result = await demo.importCatalog('Consulta,Servicios,100,activo', 'mercado');
  assert.deepEqual(result, { count: 1, persisted: true });
  await assert.rejects(demo.importCatalog('Inválido,,100,pendiente', 'mercado'));
  const reloaded = createStore();
  await reloaded.load();
  assert.equal(reloaded.current().color, '#2563EB');
  assert.equal(reloaded.current().catalog.at(-1).name, 'Consulta');
  assert.equal(reloaded.current().catalog.length, seed[0].catalog.length + 1);
  reloaded.selectBusiness('barberia');
  assert.equal(reloaded.current().color, seed[1].color);
  assert.deepEqual(reloaded.current().catalog, seed[1].catalog);
});

test('el CSV usa una sola escritura con versión y no escribe en negocios suspendidos o vencidos', async t => {
  let state = 'suspended';
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === './api/session') return Response.json({ role: 'admin', businesses: [
      { ...seed[0], version: 7, subscription_state: state, accessRole: 'admin' },
    ] });
    const { data, version } = JSON.parse(options.body);
    requests.push({ url, method: options.method, version, entries: data.catalog.length });
    return Response.json({ ...data, version: 8 });
  });
  const store = createStore('true');
  const csv = 'Consulta,Servicios,100,activo\nPaquete,Servicios,200,inactivo';
  for (const status of ['suspended', 'expired']) {
    state = status;
    await store.load();
    await assert.rejects(store.importCatalog(csv, 'mercado', 7), { status: 403, message: inactiveSubscription });
  }
  assert.equal(requests.length, 0);
  state = 'active';
  await store.load();
  assert.deepEqual(await store.importCatalog(csv, 'mercado', 7), { count: 2, persisted: true });
  assert.deepEqual(requests, [{ url: './api/business/mercado/catalog', method: 'PUT', version: 7, entries: seed[0].catalog.length + 2 }]);
});

test('genera matrices QR Model 2 que coinciden con referencia independiente', () => {
  const fixtures = [
    ['https://ex.co', 21, '21294a4250e9b60383eecce292b4f099a5ff811dd00bd42864b77736b30df491'],
    ['https://oficio.example/niño', 25, 'cf3d354168b2cb1633dd3dd6bae71530c222cd6d1290f3745d4320238b339b1a'],
    ['https://oficio.example/' + 'abc/'.repeat(100), 69, 'bd4ccdabb9d6e80b626249c2d9f22fdf22b18160ddffe5aa4b050fb6d82a62a7'],
  ];
  for (const [url, size, expected] of fixtures) {
    const qr = encodeQr(url);
    assert.equal(qr.length, size);
    const serialized = qr.map(row => row.map(pixel => pixel ? '1' : '0').join('')).join('');
    assert.equal(createHash('sha256').update(serialized).digest('hex'), expected);
  }
});
