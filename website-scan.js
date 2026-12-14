import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

const maxBytes = 512 * 1024;
const timeoutMs = 8000;
let activeScans = 0;
const failure = (status, message) => Object.assign(new Error(message), { status });

function websiteUrl(value) {
  const url = typeof value === 'string' && value.length <= 2048 ? URL.parse(value.trim()) : null;
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.port || !url.hostname.includes('.') || /\.(local|localhost|internal|home\.arpa)\.?$/i.test(url.hostname)) {
    throw failure(422, 'Escribe la URL pública de un sitio web.');
  }
  url.hash = '';
  return url;
}

function isPublicIPv4(address) {
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split('.').map(Number);
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 0 || b === 168 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

async function publicAddress(hostname, resolve) {
  const records = isIP(hostname) ? [{ address: hostname, family: 4 }] :
    await resolve(hostname, { family: 4, all: true });
  if (!records.length || records.some(record => !isPublicIPv4(record.address))) {
    throw failure(422, 'La URL debe apuntar a un sitio público accesible.');
  }
  return records[0].address;
}

function readPage(url, address, signal) {
  return new Promise((resolve, reject) => {
    const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
    // Keep the original Host/SNI, while pinning the connection to the checked address.
    const req = request(url, {
      agent: false, family: 4, signal,
      lookup: (_host, options, done) => options.all ? done(null, [{ address, family: 4 }]) : done(null, address, 4),
      headers: {
        'User-Agent': 'Oficio/1.0 (Website identity preview)',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Encoding': 'identity',
      },
    }, res => {
      const status = res.statusCode ?? 502;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.destroy();
        return resolve({ redirect: res.headers.location });
      }
      if (status < 200 || status >= 300 || !/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(res.headers['content-type'] ?? '') ||
          ![undefined, 'identity'].includes(res.headers['content-encoding']) || Number(res.headers['content-length']) > maxBytes) {
        res.destroy();
        return reject(failure(422, 'El sitio no entregó una página HTML compatible.'));
      }
      let size = 0;
      const chunks = [];
      res.on('data', chunk => {
        size += chunk.length;
        if (size > maxBytes) {
          reject(failure(422, 'La página supera el tamaño admitido.'));
          res.destroy();
        } else chunks.push(chunk);
      });
      res.on('error', reject);
      res.on('end', () => resolve({ html: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.end();
  });
}

function decode(value = '') {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (entity, token) => {
    const key = token.toLowerCase();
    if (!key.startsWith('#')) return { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }[key] ?? entity;
    const point = key.startsWith('#x') ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
    return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : entity;
  });
}

const plain = (value = '', max = 280) => decode(value.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, max);
const tags = (html, tag) => Array.from(html.matchAll(new RegExp('<(?:' + tag + ')' + '\\b(?:[^>"\\\']|"[^"]*"|\'[^\']*\')*>', 'gi')), entry => {
  const pairs = Array.from(entry[0].replace(/^<[a-z]+/i, '').matchAll(/([^\s=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s<>]+))/g),
    ([, name, a, b, c]) => [name.toLowerCase(), decode(a ?? b ?? c)]);
  return Object.fromEntries(pairs);
});

function brandColors(html, themeColor) {
  const scores = new Map();
  const add = (raw, weight) => {
    let hex = raw?.trim().toUpperCase();
    if (!/^#(?:[0-9A-F]{3}|[0-9A-F]{6})$/.test(hex ?? '')) return;
    if (hex.length === 4) hex = '#' + Array.from(hex.slice(1), digit => digit + digit).join('');
    const values = hex.slice(1).match(/../g).map(channel => Number.parseInt(channel, 16));
    const max = Math.max(...values), min = Math.min(...values);
    if (max < 25 || min > 235 || max - min < 28 || (max - min) / max < .2) return;
    scores.set(hex, (scores.get(hex) ?? 0) + weight);
  };
  add(themeColor, 1000);
  const code = html.match(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi)?.join('\n') ?? '';
  for (const [, color] of code.matchAll(/--(?:color-)?(?:primary|brand|main|accent)\s*:\s*(#[0-9a-f]{6}|#[0-9a-f]{3})(?![0-9a-f])/gi)) add(color, 30);
  for (const [, color] of code.matchAll(/(#[0-9a-f]{6}|#[0-9a-f]{3})(?![0-9a-f])/gi)) add(color, 1);
  for (const el of tags(html, 'button|header|a')) {
    for (const [, color] of (el.style ?? '').matchAll(/(#[0-9a-f]{6}|#[0-9a-f]{3})(?![0-9a-f])/gi)) add(color, 2);
  }
  return [...scores].sort((left, right) => right[1] - left[1]).slice(0, 5).map(([hex]) => hex);
}

function resolvedUrl(value, base) {
  const url = value && URL.parse(value, base);
  return url && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url : null;
}

export function extractWebsiteIdentity(rawHtml, url) {
  const html = rawHtml.replace(/<!--[\s\S]*?-->|<(script|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  const meta = new Map(tags(html, 'meta').map(item => [(item.name ?? item.property ?? '').toLowerCase(), item.content]));
  const title = plain(html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1], 120)
    .replace(/\s*[|\u2013\u2014-]\s*(?:inicio|home|tienda(?:\s+online)?|página principal|próximamente)\s*$/i, '');
  const name = plain(meta.get('og:site_name') || meta.get('application-name') || title, 90);
  const description = plain(meta.get('description') || meta.get('og:description'), 160);
  const navigation = (html.match(/<(header|nav)\b[^>]*>[\s\S]*?<\/\1\s*>/gi) ?? []).join(' ');
  const headerLogos = tags(navigation, 'img')
    .filter(image => /logo/i.test([image.src, image.alt, image.id, image.class].join(' ')))
    .map(image => image.src);
  const links = tags(html, 'link');
  const icon = links.find(link => link.rel?.toLowerCase().split(/\s+/).includes('apple-touch-icon'))?.href;
  const logo = [...headerLogos, icon, meta.get('og:image')]
    .map(value => resolvedUrl(value, url)).find(candidate => candidate?.protocol === 'https:');
  const canonical = resolvedUrl(links.find(link => link.rel?.toLowerCase() === 'canonical')?.href, url);
  const website = canonical?.origin === url.origin ? canonical : new URL(url);
  website.search = '';
  website.hash = '';

  const hrefs = tags(html, 'a').map(link => link.href ?? '');
  const visible = plain(html.replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' '), maxBytes);
  const emailPattern = /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/i;
  const email = (hrefs.filter(href => /^mailto:/i.test(href)).map(href => href.slice(7).split('?')[0])
    .find(value => new RegExp('^' + emailPattern.source + '$', 'i').test(value)) ?? visible.match(emailPattern)?.[0] ?? '').slice(0, 90);
  const phoneFromLink = href => {
    if (/^tel:/i.test(href)) return href.slice(4);
    const link = resolvedUrl(href, url);
    if (link?.hostname === 'wa.me') return link.pathname.slice(1);
    if (link?.hostname === 'api.whatsapp.com' && link.pathname === '/send') return link.searchParams.get('phone') ?? '';
    return '';
  };
  const phone = hrefs.map(phoneFromLink).map(value => value.replace(/\D/g, '')).find(value => /^\d{7,15}$/.test(value)) ?? '';
  const words = [name, title, description, visible, plain(navigation), ...hrefs].join(' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const food = /carnicer|carnec|alimentos|restaurante|cafeteria|panaderia|gastronom/.test(words);
  const restaurant = /restaurante|cafeteria|menu del dia|comida preparada/.test(words);
  const workshop = /taller mecanic|reparacion|mantenimien|repuesto/.test(words);
  const service = !food && /servicios?|agendar|consulta|citas/.test(words);
  const catalog = food || workshop || service || /producto|catalogo|tienda|\bmenu\b|precio|\$\s*\d/.test(words);
  const promotions = /promocion|oferta|descuento|\bcombos?\b/.test(words);
  const locations = /\bsedes?\b|sucursal|ubicacion|horario|direccion|como llegar/.test(words);
  const businessType = restaurant ? 'Restaurante / Cafetería' : workshop ? 'Taller' : service ? 'Servicios' : catalog ? 'Comercio' : '';
  const palette = brandColors(html, meta.get('theme-color'));
  return {
    name, businessType, description, logoUrl: logo?.href ?? '', brandColor: palette[0] ?? '',
    secondaryColor: palette[1] ?? '#111827', palette, coverStyle: 'brand',
    contact: { email, phone, website: website.href },
    modules: {
      catalog: { enabled: catalog, label: workshop || service ? 'Servicios' : restaurant ? 'Menú' : 'Productos' },
      promotions: { enabled: promotions, label: 'Promociones' },
      locations: { enabled: locations, label: 'Sedes' },
    },
    customFields: food ? ['Unidad de venta', 'Presentación', 'Peso'] :
      workshop || service ? ['Duración', 'Garantía', 'Referencia'] : catalog ? ['Unidad de venta', 'Presentación'] : [],
    diagnostics: [
      ...(name ? ['Nombre encontrado en el sitio'] : []),
      ...(logo ? [headerLogos.includes(logo.href) || headerLogos.some(src => resolvedUrl(src, url)?.href === logo.href) ?
        'Logo detectado en cabecera' : 'Imagen encontrada en los metadatos'] : []),
      ...(palette.length ? ['Paleta extraída del HTML y sus estilos'] : []),
      ...(catalog || promotions || locations ? ['Módulos sugeridos según el contenido de la página'] : []),
    ],
  };
}

export async function scanWebsite(value, { resolve = lookup, read = readPage } = {}) {
  let url = websiteUrl(value);
  if (activeScans >= 4) throw failure(429, 'Hay varios escaneos en curso. Vuelve a intentarlo en un momento.');
  activeScans++;
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(failure(504, 'El sitio tardó demasiado en responder.'));
      controller.abort();
    }, timeoutMs);
  });
  const run = async () => {
    for (let redirects = 0; redirects <= 3; redirects++) {
      const address = await publicAddress(url.hostname, resolve);
      controller.signal.throwIfAborted();
      const page = await read(url, address, controller.signal);
      if (page.redirect) {
        url = websiteUrl(resolvedUrl(page.redirect, url)?.href);
        continue;
      }
      const detected = extractWebsiteIdentity(page.html, url);
      if (detected.logoUrl) {
        try {
          const logo = websiteUrl(detected.logoUrl);
          if (logo.hostname !== url.hostname) await publicAddress(logo.hostname, resolve);
        } catch {
          detected.logoUrl = '';
          detected.diagnostics = detected.diagnostics.filter(item => !/^Logo|^Imagen/.test(item));
        }
      }
      if (!detected.diagnostics.length) detected.diagnostics.push('La página aporta pocos datos. Completa la identidad manualmente.');
      return { ok: true, detected };
    }
    throw failure(422, 'El sitio encadena demasiadas redirecciones.');
  };
  try { return await Promise.race([run(), timeout]); }
  catch (error) { throw error.status ? error : failure(502, 'No pudimos leer el sitio. Revisa la URL o vuelve a intentarlo.'); }
  finally { clearTimeout(timer); controller.abort(); activeScans--; }
}

