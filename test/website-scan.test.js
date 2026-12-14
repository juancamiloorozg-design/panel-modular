import assert from 'node:assert/strict';
import test from 'node:test';
import { extractWebsiteIdentity, scanWebsite } from '../website-scan.js';

const html = `<!doctype html><html><head>
<title>Otro nombre | Inicio</title><meta property="og:site_name" content="Mercado &amp; Mesa">
<meta name="description" content="Alimentos para tu hogar"><meta name="theme-color" content="#b31b24">
<meta property="og:image" content="/gen.png"><link rel="canonical" href="/tienda">
<link rel="apple-touch-icon" href="/icon.png"><style>:root{--brand:#b31b24;--accent:#d97706;color:#777}</style>
</head><body><header><img class="logo" src="/marca.webp"><nav>
<a href="/productos">Productos</a><a href="/ofertas">Promociones</a><a href="/sedes">Sedes</a></nav></header>
<a href="mailto:hola@tienda.example">Escribir</a><a href="https://wa.me/573005470956">WhatsApp</a>
</body></html>`;

test('extrae la marca, normaliza enlaces y sugiere módulos sin devolver HTML', () => {
  const detected = extractWebsiteIdentity(html, new URL('https://tienda.example/inicio'));
  assert.equal(detected.name, 'Mercado & Mesa');
  assert.equal(detected.logoUrl, 'https://tienda.example/marca.webp');
  assert.equal(detected.brandColor, '#B31B24');
  assert.equal(detected.secondaryColor, '#D97706');
  assert.deepEqual(detected.contact, {
    website: 'https://tienda.example/tienda', email: 'hola@tienda.example', phone: '573005470956',
  });
  assert.equal(detected.modules.catalog.enabled, true);
  assert.equal(detected.modules.promotions.enabled, true);
  assert.equal(detected.modules.locations.enabled, true);
  assert.deepEqual(detected.customFields, ['Unidad de venta', 'Presentación', 'Peso']);
  assert.ok(!detected.palette.includes('#777777'));
});

test('verifica cada salto y conserva la dirección verificada para conectar', async () => {
  const requests = [];
  const read = async (url, ip) => {
    requests.push([url.hostname, ip]);
    return url.hostname === 'tienda.example' ? { redirect: 'https://catalogo.example/' } : { html };
  };
  const resolve = async host => [{ address: host === 'tienda.example' ? '93.184.215.14' : '93.184.215.15', family: 4 }];
  const result = await scanWebsite('https://tienda.example/', { resolve, read });
  assert.equal(result.ok, true);
  assert.deepEqual(requests, [['tienda.example', '93.184.215.14'], ['catalogo.example', '93.184.215.15']]);
});

test('impide conectar a destinos privados incluso tras una redirección', async () => {
  const deny = { status: 422 };
  await assert.rejects(scanWebsite('http://localhost/'), deny);
  await assert.rejects(scanWebsite('http://127.0.0.1/'), deny);
  let reads = 0;
  const resolve = async host => [{ address: host === 'tienda.example' ? '93.184.215.14' : '192.168.1.5', family: 4 }];
  const read = async () => { reads++; return { redirect: 'https://privado.example/' }; };
  await assert.rejects(scanWebsite('https://tienda.example/', { resolve, read }), deny);
  assert.equal(reads, 1);
});
