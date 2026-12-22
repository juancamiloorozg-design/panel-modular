import { access, businessDraftIssues, businessShareText, newBusiness, seed, validateBusiness } from './model.js';
import { parseCatalogCsv } from './catalog-csv.js';

const storageKey = 'panel-modular-v1';
const guest = { role: '', businesses: [] };
export const inactiveSubscription = 'La suscripción de este negocio está inactiva o vencida.';
const errors = {
  401: 'Tu sesión expiró. Vuelve a iniciar sesión.',
  403: 'No tienes permiso para completar esta operación.',
  409: 'Hubo un conflicto al guardar. Copia los cambios que quieras conservar y recarga la página antes de volver a intentarlo.',
  422: 'Revisa los campos ingresados antes de volver a guardar.',
};

class StoreError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(path, { method = 'GET', data } = {}) {
  let response;
  try {
    response = await fetch((globalThis.location?.pathname === '/admin' || globalThis.location?.pathname === '/admin/' ? '/admin/api/' : './api/') + path, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new StoreError(0, 'No se pudo conectar con Oficio. Revisa tu conexión e inténtalo de nuevo.');
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof payload?.error === 'string' ? payload.error : '';
    const versionConflict = response.status === 409 && method === 'PUT' &&
      (!detail || /^(Otro cambio|Actualiza la página)/.test(detail));
    const message = versionConflict ? errors[409] : detail || errors[response.status];
    throw new StoreError(response.status, message || 'Oficio no pudo completar la operación.');
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new StoreError(response.status, 'Oficio devolvió una respuesta inesperada. Inténtalo de nuevo.');
  }
  return payload;
}

function restoreDemo() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    const businesses = saved?.businesses;
    if (Array.isArray(businesses) && businesses.length > 0 && businesses.length <= 20 &&
        businesses.every(item => typeof item?.id === 'string' && validateBusiness(item, item.id)) &&
        new Set(businesses.map(item => item.id)).size === businesses.length) {
      return { businesses, activeId: saved.activeId };
    }
  } catch {
    // El estado inicial también funciona con el almacenamiento bloqueado.
  }
  return { businesses: structuredClone(seed), activeId: seed[0].id };
}

export function createStore(mode) {
  const demo = mode === undefined;
  const emailAuth = mode === 'hosted';
  const capabilities = { publish: !demo, emailAuth, embed: emailAuth, logout: !demo };
  let businesses = [];
  let activeId;
  let sessionRole = '';
  let accountEmail = '';
  let accountName = '';
  let mustChangePassword = false;

  const current = () => businesses.find(business => business.id === activeId) ?? businesses[0];
  const role = () => sessionRole && (current()?.accessRole ?? sessionRole);

  function subscription() {
    const business = current();
    if (!business) return null;
    if (demo) return { plan: 'demo', state: 'active' };
    if (emailAuth && !business.plan) return null;
    const state = business.subscription_state ?? (business.status === 'suspended' ? 'suspended' : 'active');
    const expiresAt = business.expires_at ? Date.parse(business.expires_at) : null;
    return {
      plan: business.plan ?? 'demo',
      state: state === 'active' && expiresAt !== null && expiresAt <= Date.now() ? 'expired' : state,
    };
  }

  function setSession(session) {
    ({ businesses, role: sessionRole } = session);
    accountEmail = typeof session.accountEmail === 'string' ? session.accountEmail : '';
    accountName = typeof session.accountName === 'string' ? session.accountName : '';
    mustChangePassword = session.mustChangePassword === true;
    activeId = current()?.id;
  }

  function persistDemo() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ businesses, activeId }));
      return true;
    } catch { return false; }
  }

  async function withSession(operation) {
    try { return await operation(); }
    catch (error) {
      if (error.status === 401) {
        setSession(guest);
        throw new StoreError(401, errors[401]);
      }
      throw error;
    }
  }

  async function load({ recoveryPending = false } = {}) {
    if (demo) {
      ({ businesses, activeId } = restoreDemo());
      sessionRole = 'admin';
    } else if (!recoveryPending) setSession(await request('session'));
  }

  async function authenticate(operation, credentials, { token = null, pkce = false } = {}) {
    if (operation !== 'login' && !capabilities.emailAuth) throw new StoreError(403, errors[403]);
    const data = operation === 'login' ? credentials : { ...credentials, token, pkce };
    const result = await request(operation, { method: 'POST', data });
    if (operation === 'login') setSession(result);
    if (operation === 'initial-password') setSession(guest);
    return result;
  }

  async function logout() {
    await withSession(() => request('logout', { method: 'POST' }));
    setSession(guest);
  }

  function selectBusiness(id) {
    if (!businesses.some(business => business.id === id)) return;
    activeId = id;
    if (demo) persistDemo();
  }

  async function createBusiness(name, template) {
    const [issue] = Object.values(businessDraftIssues(name, template));
    if (issue) throw new StoreError(422, issue);
    name = name.trim();
    if (businesses.length >= 20) throw new StoreError(409, 'Puedes tener hasta 20 espacios de trabajo.');
    const business = demo ? newBusiness(crypto.randomUUID(), name, template) :
      await withSession(() => request('business', { method: 'POST', data: { name, template } }));
    if (!business) throw new StoreError(422, 'Revisa el nombre y la plantilla.');
    businesses = [...businesses, business];
    activeId = business.id;
    return !demo || persistDemo();
  }

  async function saveBusiness(update, section, version = update.version) {
    if (demo) {
      if (!validateBusiness(update, update.id)) throw new StoreError(422, 'Revisa los datos antes de guardar.');
      businesses = businesses.map(business => business.id === update.id ? update : business);
      return persistDemo();
    }
    if (current()?.id === update.id && (subscription()?.state ?? 'active') !== 'active') throw new StoreError(403, inactiveSubscription);
    if (!Number.isInteger(version)) throw new StoreError(409, errors[409]);
    const data = section === 'website' ? update.website : update;
    let updated;
    try {
      updated = await withSession(() => request('business/' + encodeURIComponent(update.id) + '/' + section, {
        method: 'PUT', data: { data, version },
      }));
    } catch (error) {
      if (error.status === 403 && error.message === inactiveSubscription) {
        businesses = businesses.map(business => business.id === update.id && business.subscription_state !== 'expired' ?
          { ...business, subscription_state: 'suspended' } : business);
        try { await load(); } catch { /* Conserva el bloqueo si el estado no se puede volver a consultar. */ }
      }
      throw error;
    }
    businesses = businesses.map(business => business.id === updated.id ? updated : business);
    return true;
  }

  async function importCatalog(csv, businessId, version) {
    const business = current();
    if (!business || business.id !== businessId) throw new StoreError(409, 'Vuelve a abrir el importador en el negocio seleccionado.');
    if (!access(role(), 'catalog')) throw new StoreError(403, errors[403]);
    if ((subscription()?.state ?? 'active') !== 'active') throw new StoreError(403, inactiveSubscription);
    if (!business.modules.catalog) throw new StoreError(409, 'Activa el catálogo antes de importar.');
    const rows = parseCatalogCsv(csv);
    if (business.catalog.length + rows.length > 500) throw new StoreError(422, 'El catálogo admite hasta 500 registros en total.');
    const imported = rows.map(entry => ({ id: crypto.randomUUID(), ...entry }));
    const persisted = await saveBusiness({ ...business, catalog: [...business.catalog, ...imported] }, 'catalog', version);
    return { count: imported.length, persisted };
  }

  const getTeam = businessId => withSession(() => request('business/' + encodeURIComponent(businessId) + '/team'));
  const updateTeam = (businessId, data) => withSession(() => request('business/' + encodeURIComponent(businessId) + '/team', { method: 'POST', data }));

  return {
    getTeam, updateTeam, capabilities, load, authenticate, logout, selectBusiness, createBusiness, saveBusiness, importCatalog, current,
    shareText: () => role() && current() ? businessShareText(current()) : '',
    get businesses() { return businesses; },
    get role() { return role(); },
    get accountEmail() { return accountEmail; },
    get accountName() { return accountName; },
    get mustChangePassword() { return mustChangePassword; },
    get subscription() { return subscription(); },
    get canCreateBusiness() { return Boolean(sessionRole) && (emailAuth || sessionRole === 'admin'); },
    get modeLabel() {
      return demo ? 'Modo demostración' : { admin: 'Administrador', editor: 'Editor', reader: 'Solo lectura' }[role()];
    },
  };
}
