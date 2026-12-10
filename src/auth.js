import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { seed } from '../public/model.js';
import { readBody } from './http.js';

const derive = promisify(scrypt);
const roles = ['admin', 'editor', 'reader'];
const cookieName = 'panel_session';
const lifetime = 8 * 60 * 60 * 1000;
const idleTime = 30 * 60 * 1000;
const busy = { status: 429, message: 'Intenta nuevamente en unos minutos.' };
const invalidCredentials = { status: 401, message: 'Usuario o contraseña incorrectos.' };

export async function prepareAccount(user, password, role) {
  if (typeof user !== 'string' || !user.trim() || user.length > 90 || typeof password !== 'string' ||
      password.length < 12 || password.length > 256 || !roles.includes(role)) {
    throw new Error('Revisa el usuario y el rol. Las contraseñas requieren entre 12 y 256 caracteres.');
  }
  const salt = randomBytes(16);
  return { user, salt, hash: await derive(password, salt, 64), role };
}

export async function prepareSeedAccounts(accounts) {
  const usernames = new Set();
  const prepared = [];
  for (const { user, password, role, businesses } of accounts) {
    if (!Array.isArray(businesses) || !businesses.length ||
        !businesses.every(id => seed.some(item => item.id === id)) || usernames.has(user)) {
      throw new Error('Revisa tus cuentas, roles y espacios. Las contraseñas requieren entre 12 y 256 caracteres.');
    }
    usernames.add(user);
    prepared.push({ ...await prepareAccount(user, password, role), businesses: new Set(businesses) });
  }
  return prepared;
}

export function createAuth(db, secureCookie, cookiePath = '/') {
  const sessions = new Map();
  const attempts = new Map();
  const dummySalt = randomBytes(16);
  let activeChecks = 0;

  function cookie(token, seconds) {
    return cookieName + '=' + token + '; Path=' + cookiePath + '; HttpOnly; SameSite=Strict; Max-Age=' + seconds + (secureCookie ? '; Secure' : '');
  }

  function getSession(request, now) {
    for (const [key, session] of sessions) {
      if (session.until <= now || session.idleUntil <= now) sessions.delete(key);
    }
    const token = request.headers.cookie?.match(/(?:^|;\s*)panel_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    const session = sessions.get(token);
    if (session) session.idleUntil = now + idleTime;
    return { token, username: session?.user, user: session && db.getUser(session.user) };
  }

  async function authenticate(request, now) {
    const ip = request.socket.remoteAddress;
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key);
    const attempt = attempts.get(ip) ?? { count: 0, until: now + 15 * 60 * 1000 };
    if (attempts.size >= 4096 && !attempts.has(ip)) return busy;
    if (attempt.count >= 15) return { status: 429, message: 'Demasiados intentos. Vuelve a intentar en unos minutos.' };
    attempt.count++;
    attempts.set(ip, attempt);

    const { user: name, password } = await readBody(request);
    const account = typeof name === 'string' ? db.getUser(name) : undefined;
    if (typeof password !== 'string' || password.length > 256) return invalidCredentials;
    if (activeChecks >= 8 || sessions.size >= 4096) return busy;
    activeChecks++;
    let hash;
    try { hash = await derive(password, account?.salt ?? dummySalt, 64); }
    finally { activeChecks--; }
    if (!account || !timingSafeEqual(hash, account.hash)) return invalidCredentials;
    attempts.delete(ip);
    return { account, name };
  }

  function startSession(previousToken, name, now) {
    sessions.delete(previousToken);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, { user: name, until: now + lifetime, idleUntil: now + idleTime });
    return cookie(token, lifetime / 1000);
  }

  function endSession(token) {
    sessions.delete(token);
    return cookie('', 0);
  }

  return { getSession, authenticate, startSession, endSession };
}
