const maxBody = 2 * 1024 * 1024;
const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

export function applySecurityHeaders(response) {
  for (const [key, value] of Object.entries(securityHeaders)) response.setHeader(key, value);
}

export function send(response, status, body, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  response.end(JSON.stringify(body));
}

export function error(response, status, message) {
  return send(response, status, { error: message });
}

export function validateJsonRequest(request, secureCookie, publicOrigin) {
  const origin = request.headers.origin;
  const expectedOrigin = publicOrigin ?? (secureCookie ? 'https://' : 'http://') + request.headers.host;
  if (request.method !== 'GET' && ((origin && origin !== expectedOrigin) || request.headers['sec-fetch-site'] === 'cross-site' ||
      !/^application\/json(?:;|$)/i.test(request.headers['content-type'] ?? ''))) {
    return { status: 415, message: 'La solicitud requiere JSON del mismo sitio.' };
  }
  if (Number(request.headers['content-length']) > maxBody) {
    return { status: 413, message: 'Solicitud demasiado grande.' };
  }
  return null;
}

export async function readBody(request) {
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

export function handleRequestError(response, problem) {
  if (response.headersSent) return response.destroy();
  const invalid = problem instanceof SyntaxError || ['Solicitud demasiado grande.', 'Se requiere un objeto JSON.'].includes(problem.message);
  if (!invalid) console.error(problem);
  return error(response, invalid ? 400 : 500, invalid ? 'Solicitud inválida.' : 'No se pudo completar la operación.');
}
