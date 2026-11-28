import { seed, moduleKeys, moduleLabels, access, catalogFields, recordFields, newBusiness, validateBusiness, websiteDefaults, publicWebsite, validateWebsite } from './model.js';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const storageKey = 'panel-modular-v1';
const symbols = { home: '▦', catalog: '▤', offers: '◇', branches: '⌖', settings: '⚙', website: '↗' };
const serverMode = document.querySelector('meta[name="panel-server"]')?.content;
const demo = serverMode === undefined;
const hosted = serverMode === 'hosted';
const authLink = hosted ? new URLSearchParams(location.hash.slice(1)) : new URLSearchParams();
const recoveryCode = hosted ? new URLSearchParams(location.search).get('code') : null;
const expiredRecovery = !!(hosted && authLink.get('type') === 'recovery' && !authLink.get('token') && !recoveryCode);
let emailToken = recoveryCode ?? authLink.get('token');
let authMode = recoveryCode ? 'reset' : emailToken ? (authLink.get('type') === 'recovery' ? 'reset' : 'confirm') :
  expiredRecovery ? 'recover' : 'login';
if (hosted && (emailToken || authLink.has('access_token') || authLink.has('error'))) {
  history.replaceState(null, '', location.pathname);
}
const api = async (path, opts = {}) => {
  const response = await fetch('./api/' + path, {
    ...opts, headers: { 'Content-Type': 'application/json' },
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error);
  return payload;
};
let businesses = structuredClone(seed);
let activeId = seed[0].id;
let role = demo ? 'admin' : '';
let query = '';
let filter = 'all';
let section = 'home';
const main = $('#main');
const editor = $('#editor');
const current = () => businesses.find(business => business.id === activeId) ?? businesses[0];
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
const visibleFields = business => catalogFields.flatMap((field, index) => business[field] ?
  [[business[field], recordFields[index]]] : []);
const status = item => '<span class="pill ' + (item.active ? 'active">Activo' : 'inactive">Inactivo') + '</span>';
const notice = message => {
  const target = editor.open ? $('#dialog-notice') : $('#notice');
  target.textContent = message;
  clearTimeout(notice.timer);
  notice.timer = setTimeout(() => { target.textContent = ''; }, 4000);
};
const displayValue = (key, value) => ({ catalog: money.format(value), offers: value + ' %', branches: esc(value) })[key];
const pageTitle = (name, description, controls = '') =>
  '<div class="page-title"><div><h1>' + esc(name) + '</h1><p>' + esc(description) + '</p></div>' + controls + '</div>';

function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(saved?.businesses) && saved.businesses.length > 0 && saved.businesses.length <= 20 &&
        saved.businesses.every(item => typeof item?.id === 'string' && validateBusiness(item, item.id)) &&
        new Set(saved.businesses.map(item => item.id)).size === saved.businesses.length) {
      businesses = saved.businesses;
      activeId = saved.activeId;
    }
  } catch { /* The default demo also works without browser storage. */ }
}

function saveDemo(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ businesses: next, activeId }));
    return true;
  } catch { return false; }
}

async function save(update, targetSection, version) {
  if (demo) {
    if (!validateBusiness(update, update.id)) throw new Error('Revisa los datos antes de guardar.');
    businesses = businesses.map(item => item.id === update.id ? update : item);
    return saveDemo(businesses);
  }
  const data = targetSection === 'website' ? update.website : update;
  const result = await api('business/' + update.id + '/' + targetSection, {
    method: 'PUT', body: JSON.stringify({ data, version }),
  });
  businesses = businesses.map(item => item.id === update.id ? result : item);
  return true;
}

function rowTable(business, key, entries, editable) {
  const valueLabel = { catalog: 'Precio', offers: 'Descuento', branches: 'Horario' }[key];
  const detailLabel = { catalog: 'Categoría', offers: 'Descripción', branches: 'Dirección' }[key];
  const headers = key === 'catalog' ? visibleFields(business) : [];
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="Tabla de registros"><table><thead><tr><th>Nombre</th><th>' + detailLabel + '</th><th>' + valueLabel + '</th>' +
    headers.map(([label]) => '<th>' + esc(label) + '</th>').join('') +
    '<th>Estado</th>' + (editable ? '<th><span class="sr">Acciones</span></th>' : '') + '</tr></thead><tbody>' +
    entries.map(item => '<tr><td><strong>' + esc(item.name) + '</strong></td><td>' + esc(item.detail || '—') +
      '</td><td>' + displayValue(key, item.value) + '</td>' +
      headers.map(([, field]) => '<td>' + esc(item[field] || '—') + '</td>').join('') +
      '<td>' + status(item) + '</td>' +
      (editable ? '<td><button class="subtle" data-edit="' + esc(item.id) + '" aria-label="Editar ' + esc(item.name) + '">Editar</button></td>' : '') +
      '</tr>').join('') + '</tbody></table></div>';
}

function summary(business, labels) {
  const keys = moduleKeys.filter(key => business.modules[key]);
  const stats = keys.map(key => {
    const entries = business[key];
    return { key, total: entries.length, active: entries.filter(item => item.active).length };
  });
  const total = stats.reduce((sum, item) => sum + item.total, 0);
  const active = stats.reduce((sum, item) => sum + item.active, 0);
  const percent = total ? Math.round(active * 100 / total) : 0;
  const hero = '<section class="hero"><div class="hero-copy">' +
    '<div class="hero-context">' +
    (business.logo ? '<img class="hero-logo" src="' + esc(business.logo) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '<span>' + esc(business.industry || 'Espacio de trabajo') + '</span></div>' +
    '<h1>' + esc(business.name) + '</h1><p>Gestiona el catálogo y la operación de tu negocio.</p>' +
    (business.modules.catalog ? '<a class="hero-link" href="#catalog">Abrir catálogo <span aria-hidden="true">↗</span></a>' :
      access(role, 'settings') ? '<a class="hero-link" href="#settings">Configurar negocio <span aria-hidden="true">↗</span></a>' : '') +
    '</div>' + (total ? '<div class="hero-chart"><div class="ring" style="--progress:' + percent + '%"><strong>' +
      percent + '%</strong></div><div><strong>Registros activos</strong><small>' +
      active + ' de ' + total + ' registros</small></div></div>' : '') + '</section>';
  const metrics = stats.length ? '<div class="cards" aria-label="Indicadores del negocio">' + stats.map(({ key, total, active }) =>
    '<a class="card metric" href="#' + key + '"><span class="metric-icon icon-' + key + '" aria-hidden="true">' +
    symbols[key] + '</span><span class="metric-label">' + esc(labels[key]) + '</span>' +
    '<span class="metric-arrow" aria-hidden="true">↗</span><strong>' + total + '</strong><small>' +
    '<span class="status-dot' + (active ? '' : ' status-dot-muted') + '" aria-hidden="true"></span>' + active + (active === 1 ? ' activo' : ' activos') + '</small></a>'
  ).join('') + '</div>' : '';
  const catalog = business.modules.catalog ? '<section class="card"><div class="card-header"><div><h2>' +
    esc(labels.catalog) + '</h2><p>Vista previa del catálogo</p></div><a class="text-action" href="#catalog">Ver todos <span aria-hidden="true">→</span></a></div>' +
    (business.catalog.length ? rowTable(business, 'catalog', business.catalog.slice(0, 5), false) : '<p class="empty">El catálogo está vacío.</p>') +
    '</section>' : '';
  const branches = business.modules.branches ? '<section class="card branches-card"><div class="card-header"><div><h2>Sedes</h2><p>Ubicaciones del negocio</p></div>' +
    '<a class="text-action" href="#branches">Ver todas <span aria-hidden="true">→</span></a></div>' +
    (business.branches.length ? '<ul class="branch-list">' + business.branches.slice(0, 4).map(item =>
      '<li><span class="branch-icon" aria-hidden="true">⌖</span><div><strong>' + esc(item.name) +
      '</strong><small>' + esc(item.detail || 'Dirección pendiente') + '</small></div>' + status(item) + '</li>'
    ).join('') + '</ul>' : '<p class="empty">Todavía no hay sedes registradas.</p>') + '</section>' : '';
  return hero + metrics + '<div class="overview-grid' + (catalog && branches ? ' with-sides' : '') + '">' + catalog + branches + '</div>' +
    (keys.length === 0 ? '<p class="empty">' + (access(role, 'settings') ?
      'Activa módulos desde Configuración para empezar.' : 'Este espacio todavía no tiene módulos activos.') + '</p>' : '');
}

function collection(business, key, label) {
  const editable = access(role, key);
  const entries = business[key].filter(item => {
    const matched = [item.name, item.detail, ...(key === 'catalog' ? visibleFields(business).map(([, field]) => item[field]) : [])].join(' ').toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es'));
    return matched && (filter === 'all' || item.active === (filter === 'active'));
  });
  return pageTitle(label, 'Consulta y organiza los registros de ' + business.name + '.',
    editable ? '<button class="primary" data-edit="">＋ Nuevo registro</button>' : '') +
    '<section class="card"><div class="toolbar"><input id="search" type="search" placeholder="Buscar por nombre o descripción" aria-label="Buscar registros" value="' + esc(query) +
    '"><select id="filter" aria-label="Filtrar por estado">' +
    [['all', 'Todos los estados'], ['active', 'Activos'], ['inactive', 'Inactivos']].map(([value, text]) =>
      '<option value="' + value + '"' + (filter === value ? ' selected' : '') + '>' + text + '</option>').join('') +
    '</select></div><div id="results">' +
    (entries.length ? rowTable(business, key, entries, editable) : '<p class="empty">No hay registros para mostrar.</p>') +
    '</div></section>';
}

function input(label, name, value, attrs = '') {
  return '<label class="field">' + esc(label) + '<input name="' + name + '" value="' + esc(value) + '" ' + attrs + '></label>';
}

function settings(business) {
  return pageTitle('Configuración', 'Personaliza este espacio de trabajo.') +
    '<form id="settings-form"><section class="card settings-card"><h2>Identidad y contacto</h2><div class="fields">' +
      input('Nombre del negocio', 'name', business.name, 'required maxlength="90"') +
      input('Tipo de negocio', 'industry', business.industry, 'maxlength="90"') +
      input('Correo', 'email', business.email, 'type="email" maxlength="90"') +
      input('WhatsApp o teléfono', 'phone', business.phone, 'type="tel" maxlength="90"') +
      input('URL HTTPS del logo', 'logo', business.logo, 'type="url" maxlength="500" pattern="https://.+"') +
      input('Color de marca', 'color', business.color, 'type="color"') +
    '</div></section><section class="card settings-card"><h2>Módulos y catálogo</h2><div class="fields">' +
      input('Nombre del catálogo en el menú', 'catalogLabel', business.catalogLabel, 'required maxlength="90"') +
      catalogFields.map((key, index) => input('Campo personalizado ' + (index + 1), key, business[key], 'maxlength="90"')).join('') +
    '</div><div class="checks">' + moduleKeys.map(key =>
      '<label><input type="checkbox" name="' + key + '"' + (business.modules[key] ? ' checked' : '') + '> ' +
      { catalog: 'Catálogo', offers: 'Promociones', branches: 'Sedes' }[key] + '</label>').join('') +
    '</div></section><button class="primary">Guardar cambios</button></form>';
}

function websitePreview(site) {
  function cards(title, rows, details) {
    if (!rows) return '';
    return '<section class="web-section"><h3>' + esc(title) + '</h3><div class="web-items">' +
      (rows.length ? rows.map(row => '<article><strong>' + esc(row.name) + '</strong>' +
        details(row).filter(Boolean).map(value => '<span>' + esc(value) + '</span>').join('') +
        '</article>').join('') : '<p>Sin registros activos.</p>') + '</div></section>';
  }
  return '<div class="web-sample ' + (site.layout === 'list' ? 'web-list' : 'web-cards') + '">' +
    '<div class="web-sample-title">' + (site.logo ? '<img src="' + esc(site.logo) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '<div><h2>' + esc(site.headline) + '</h2>' + (site.intro ? '<p>' + esc(site.intro) + '</p>' : '') + '</div></div>' +
    (site.catalog ? cards(site.catalog.title, site.catalog.items, item =>
      [item.category, money.format(item.price), ...item.fields.map(field => field.label + ': ' + field.value)]) : '') +
    cards('Promociones', site.offers, item => [item.description, item.discount + ' % de descuento']) +
    cards('Sedes', site.branches, item => [item.address, item.hours]) + '</div>';
}

function websiteSettings(business) {
  const settings = { ...websiteDefaults, ...business.website };
  const publication = settings.key ? location.origin + '/api/public/website/' + encodeURIComponent(settings.key) : '';
  const toggles = [
    ['catalog', 'Catálogo activo'], ['offers', 'Promociones activas'],
    ['branches', 'Sedes activas, con dirección y horario'], ['customFields', 'Campos personalizados del catálogo'],
  ];
  return pageTitle('Conectar sitio web', 'Prepara el contenido que verá el cliente en su página.') +
    '<form id="website-form"><section class="card settings-card"><h2>Contenido y presentación</h2>' +
    '<div class="fields">' + input('Título público', 'headline', settings.headline, 'maxlength="90" placeholder="Nombre del negocio"') +
    input('Descripción pública', 'intro', settings.intro, 'maxlength="280"') +
    '<label class="field">Diseño de la vista previa<select name="layout">' +
    '<option value="cards"' + (settings.layout === 'cards' ? ' selected' : '') + '>Tarjetas</option>' +
    '<option value="list"' + (settings.layout === 'list' ? ' selected' : '') + '>Lista</option></select></label></div>' +
    '<p>El logo y el color se toman de <a class="text-action" href="#settings">Configuración</a>.</p><div class="checks">' +
    toggles.map(([key, label]) => '<label><input type="checkbox" name="' + key + '"' +
      (settings[key] ? ' checked' : '') + '> ' + esc(label) + '</label>').join('') + '</div>' +
    (demo ? '' : '<div class="checks"><label><input type="checkbox" name="publish"' + (publication ? ' checked' : '') +
      '> Publicar catálogo en una URL accesible desde cualquier sitio</label></div>') +
    '<div class="website-actions"><button class="primary">Guardar apariencia</button></div></section></form>' +
    '<section class="card settings-card"><h2>Conexión con la página del cliente</h2>' +
    (demo ? '<p>Descarga el catálogo público en JSON e intégralo como archivo en la web del cliente. Cada descarga refleja los datos guardados en este navegador.</p>' :
      publication ? '<p>La web del cliente puede leer esta URL. El contenido se actualiza al guardar cambios en Oficio.</p>' +
        '<pre class="integration-code"><code>' + esc(publication) + '</code></pre>' +
        (hosted ? '<p>Para insertar el catálogo, pega este bloque HTML en la página del cliente.</p><pre class="integration-code"><code>' +
          esc('<script src="' + location.origin + '/embed.js" data-catalogo="' + settings.key + '"></script>') + '</code></pre>' : '') +
        '<p>Desactiva la publicación para revocar esta URL.</p>' :
        '<p>Activa la publicación y guarda para obtener una URL de lectura. Los datos públicos se pueden consultar sin iniciar sesión.</p>') +
    '<button class="subtle" type="button" id="download-website">Descargar catálogo público (JSON)</button></section>' +
    '<section class="card settings-card"><h2 class="preview-label">Vista previa del sitio</h2>' +
    '<div id="website-preview">' + websitePreview(publicWebsite(business, settings)) + '</div></section>';
}

function websiteForm(values) {
  return {
    headline: String(values.get('headline')).trim(), intro: String(values.get('intro')).trim(), layout: values.get('layout'),
    ...Object.fromEntries(['catalog', 'offers', 'branches', 'customFields'].map(key => [key, values.has(key)])),
  };
}

function downloadJson(data, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function render() {
  if (!role && hosted) {
    $('.shell').classList.add('signed-out');
    const reset = authMode === 'reset';
    const confirm = authMode === 'confirm';
    const recovery = authMode === 'recover';
    const headings = { login: 'Ingresar a Oficio', signup: 'Crear cuenta', recover: 'Recuperar contraseña',
      confirm: 'Confirmar correo', reset: 'Cambiar contraseña' };
    const passwords = !confirm && !recovery ?
      '<label class="field">Contraseña<input name="password" type="password" required minlength="12" maxlength="72" autocomplete="' +
      (authMode === 'login' ? 'current-password' : 'new-password') + '"></label>' : '';
    main.innerHTML = '<form id="login" class="card settings-card"><h1>' + headings[authMode] + '</h1>' +
      (!confirm && !reset ? input('Correo', 'email', '', 'type="email" required maxlength="254" autocomplete="email"') : '') +
      passwords + '<button class="primary">' + headings[authMode] + '</button></form>' +
      '<div class="auth-actions"><button class="subtle" data-auth="login">Ingresar</button>' +
      '<button class="subtle" data-auth="signup">Crear cuenta</button>' +
      '<button class="subtle" data-auth="recover">Recuperar contraseña</button></div>';
    return;
  }
  if (!role) {
    $('.shell').classList.add('signed-out');
    main.innerHTML = '<form id="login" class="card settings-card"><h1>Ingresar al panel</h1>' +
      input('Usuario', 'user', '', 'required maxlength="90" autocomplete="username"') +
      '<label class="field">Contraseña<input name="password" type="password" required maxlength="256" autocomplete="current-password"></label>' +
      '<button class="primary">Iniciar sesión</button></form>';
    return;
  }
  $('.shell').classList.remove('signed-out');
  const business = current();
  if (hosted && !business) {
    $('#business').innerHTML = '';
    $('#nav').innerHTML = '';
    $('#create-business').hidden = false;
    $('#download-business').hidden = true;
    $('#logout').hidden = false;
    $('#mode').textContent = 'Cuenta de Oficio';
    main.innerHTML = pageTitle('Configura tu negocio', 'Crea tu espacio para guardar tus datos y conectar tu catálogo.');
    return;
  }
  if (hosted) role = business.accessRole;
  const labels = { home: 'Resumen', ...moduleLabels(business), settings: 'Configuración', website: 'Conectar sitio web' };
  const allowed = ['home', ...moduleKeys.filter(key => business.modules[key]), ...(access(role, 'settings') ? ['settings', 'website'] : [])];
  if (!allowed.includes(section)) section = 'home';
  document.documentElement.style.setProperty('--accent', business.color);
  $('#business').innerHTML = businesses.map(item =>
    '<option value="' + esc(item.id) + '"' + (business.id === item.id ? ' selected' : '') + '>' + esc(item.name) + '</option>').join('');
  $('#nav').innerHTML = allowed.map(key => {
    const hash = key === 'home' ? 'inicio' : key;
    return '<a href="#' + hash + '"' + (key === section ? ' aria-current="page"' : '') + '><span aria-hidden="true">' +
      symbols[key] + '</span><span class="nav-label">' + esc(labels[key]) + '</span></a>';
  }).join('');
  $('#breadcrumb-business').textContent = business.name;
  $('#breadcrumb-section').textContent = labels[section];
  $('#avatar').textContent = initials(business.name);
  $('#mode').textContent = demo ? 'Modo demostración' : role === 'admin' ? 'Administrador' : role === 'editor' ? 'Editor' : 'Solo lectura';
  $('#logout').hidden = demo;
  $('#create-business').hidden = !hosted && !demo && role !== 'admin';
  $('#download-business').hidden = role !== 'admin';
  main.innerHTML = section === 'home' ? summary(business, labels) : section === 'settings' ? settings(business) :
    section === 'website' ? websiteSettings(business) : collection(business, section, labels[section]);
}

function openBusinessForm() {
  editor.innerHTML = '<form id="entry-form"><div class="dialog-header"><h2>Crear negocio</h2>' +
    '<button type="button" class="subtle" data-close aria-label="Cerrar">✕</button></div>' +
    input('Nombre del negocio', 'name', '', 'required maxlength="90" autofocus') +
    '<label class="field">Plantilla<select name="template"><option value="tienda">Tienda</option>' +
    '<option value="servicios">Servicios</option><option value="taller">Taller mecánico</option>' +
    '<option value="blanco">Espacio en blanco</option></select></label>' +
    '<div id="dialog-notice" role="status"></div><div class="dialog-actions"><button class="primary">Crear negocio</button></div></form>';
  editor.dataset.mode = 'business';
  editor.showModal();
}

async function createBusiness(form) {
  await saveForm(form, async values => {
    const name = String(values.get('name')).trim();
    const template = String(values.get('template'));
    if (!name) throw new Error('Escribe el nombre del negocio.');
    if (businesses.length >= 20) throw new Error('Puedes tener hasta 20 espacios de trabajo.');
    const business = demo ? newBusiness(crypto.randomUUID(), name, template) :
      await api('business', { method: 'POST', body: JSON.stringify({ name, template }) });
    businesses = [...businesses, business];
    activeId = business.id;
    if (hosted) role = business.accessRole;
    const persisted = !demo || saveDemo(businesses);
    editor.close();
    location.hash = 'settings';
    navigate();
    notice(persisted ? 'Negocio creado. Ya puedes personalizarlo.' : 'Negocio creado para esta visita.');
  });
}

$('#create-business').addEventListener('click', openBusinessForm);
$('#download-business').addEventListener('click', () => {
  const { version, ...business } = current();
  const { website, ...snapshot } = business;
  if (website) {
    const { key, ...appearance } = website;
    snapshot.website = appearance;
  }
  downloadJson(snapshot, 'oficio-' + business.id);
});

function showEditor(id) {
  editor.dataset.mode = 'record';
  const business = current();
  const item = business[section].find(entry => entry.id === id);
  const key = section;
  const fields = {
    catalog: ['Categoría', 'Precio en COP', 'type="number" min="0" max="1000000000" step="1" required'],
    offers: ['Descripción', 'Descuento (%)', 'type="number" min="0" max="100" step="0.01" required'],
    branches: ['Dirección', 'Horario', 'maxlength="160"'],
  }[key];
  editor.innerHTML = '<form id="entry-form"><div class="dialog-header"><h2>' +
    (item ? 'Editar registro' : 'Nuevo registro') + '</h2><button type="button" class="subtle" data-close aria-label="Cerrar">✕</button></div>' +
    input('Nombre', 'name', item?.name, 'required maxlength="100" autofocus') +
    input(fields[0], 'detail', item?.detail, 'maxlength="160"') + input(fields[1], 'value', item?.value, fields[2]) +
    (key === 'catalog' ? visibleFields(business).map(([label, field]) => input(label, field, item?.[field], 'maxlength="160"')).join('') : '') +
    '<label class="record-status"><input type="checkbox" name="active"' + (item?.active !== false ? ' checked' : '') + '> Activo</label>' +
    '<div id="dialog-notice" role="status"></div>' +
    '<div class="dialog-actions">' + (item ? '<button type="button" class="danger" data-delete>Eliminar</button>' : '') +
    '<button class="primary">Guardar registro</button></div></form>';
  editor.dataset.id = id;
  editor.dataset.version = business.version ?? '';
  editor.showModal();
}

async function saveForm(form, action) {
  const buttons = [...form.querySelectorAll('button')];
  if (form.dataset.saving) return;
  form.dataset.saving = 'true';
  for (const button of buttons) button.disabled = true;
  try { await action(new FormData(form)); }
  catch (error) { notice(error.message); }
  finally {
    delete form.dataset.saving;
    for (const button of buttons) button.disabled = false;
  }
}

async function updateCollection(form, deleting = false) {
  await saveForm(form, async values => {
    const business = current();
    const key = section;
    const id = editor.dataset.id;
    const name = String(values.get('name')).trim();
    if (!deleting && !name) throw new Error('Escribe el nombre del registro.');
    const previous = business[key].find(entry => entry.id === id);
    const item = {
      id: id || crypto.randomUUID(), name, detail: String(values.get('detail')).trim(),
      value: key === 'branches' ? String(values.get('value')).trim() : Number(values.get('value')),
      active: values.has('active'),
      ...Object.fromEntries(recordFields.map(field => [field, String(values.get(field) ?? previous?.[field] ?? '').trim()])),
    };
    const records = deleting ? business[key].filter(entry => entry.id !== id) :
      id ? business[key].map(entry => entry.id === id ? item : entry) : [...business[key], item];
    if (records.length > 500) throw new Error('Este módulo admite hasta 500 registros.');
    const persisted = await save({ ...business, [key]: records }, key, Number(editor.dataset.version));
    editor.close();
    render();
    notice(persisted ? (deleting ? 'Registro eliminado.' : 'Registro guardado.') : 'Cambio aplicado durante esta visita.');
  });
}

function navigate() {
  section = location.hash.slice(1) || 'home';
  query = '';
  filter = 'all';
  render();
}

$('#business').addEventListener('change', event => {
  activeId = event.target.value;
  if (demo) saveDemo(businesses);
  if (location.hash !== '#inicio') location.hash = 'inicio';
  else navigate();
});

main.addEventListener('input', event => {
  const webForm = event.target.closest('#website-form');
  if (webForm) {
    $('#website-preview').innerHTML = websitePreview(publicWebsite(current(), websiteForm(new FormData(webForm))));
    return;
  }
  if (!['search', 'filter'].includes(event.target.id)) return;
  query = $('#search').value;
  filter = $('#filter').value;
  const template = document.createElement('template');
  template.innerHTML = collection(current(), section, moduleLabels(current())[section]);
  $('#results').replaceChildren(...template.content.querySelector('#results').childNodes);
});

main.addEventListener('click', event => {
  const authButton = event.target.closest('[data-auth]');
  if (authButton && hosted) {
    authMode = authButton.dataset.auth;
    emailToken = null;
    render();
    return;
  }
  if (event.target.closest('#download-website') && role === 'admin') {
    const business = current();
    downloadJson(publicWebsite(business, { ...websiteDefaults, ...business.website }), 'catalogo-publico');
    return;
  }
  const button = event.target.closest('[data-edit]');
  if (button && access(role, section)) showEditor(button.dataset.edit);
});

main.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  saveForm(form, async values => {
    if (form.id === 'login') {
      const credentials = Object.fromEntries(values);
      if (hosted && authMode !== 'login') {
        const result = await api(authMode, { method: 'POST', body: JSON.stringify({ ...credentials, token: emailToken, pkce: !!recoveryCode && authMode === 'reset' }) });
        authMode = 'login';
        emailToken = null;
        render();
        notice(result.message);
        return;
      }
      const session = await api('login', { method: 'POST', body: JSON.stringify(credentials) });
      ({ businesses, role } = session);
      if (!businesses.some(item => item.id === activeId)) activeId = businesses[0]?.id;
      navigate();
      return;
    }
    const business = current();
    if (form.id === 'website-form') {
      const website = websiteForm(values);
      if (!validateWebsite(website)) throw new Error('Revisa los datos de la página.');
      const persisted = await save({ ...business, website: { ...website, publish: values.has('publish') } }, 'website', business.version);
      render();
      notice(persisted ? 'Apariencia guardada.' : 'Cambio aplicado durante esta visita.');
      return;
    }
    const config = Object.fromEntries(['name', 'industry', 'email', 'phone', 'logo', 'color', 'catalogLabel', ...catalogFields]
      .map(key => [key, String(values.get(key)).trim()]));
    if (!config.name || !config.catalogLabel) throw new Error('Completa el nombre del negocio y del catálogo.');
    config.modules = Object.fromEntries(moduleKeys.map(key => [key, values.has(key)]));
    const persisted = await save({ ...business, ...config }, 'settings', business.version);
    render();
    notice(persisted ? 'Configuración guardada.' : 'Cambio aplicado durante esta visita.');
  });
});

editor.addEventListener('submit', event => {
  event.preventDefault();
  if (editor.dataset.mode === 'business') createBusiness(event.target);
  else updateCollection(event.target);
});
editor.addEventListener('cancel', event => {
  if (editor.querySelector('form')?.dataset.saving) event.preventDefault();
});
editor.addEventListener('click', event => {
  if (event.target.closest('[data-close]')) editor.close();
  if (event.target.closest('[data-delete]') && confirm('¿Eliminar este registro?')) updateCollection($('#entry-form'), true);
});
$('#logout').addEventListener('click', async () => {
  try {
    await api('logout', { method: 'POST' });
    role = '';
    businesses = [];
    render();
  } catch (error) { notice(error.message); }
});

addEventListener('hashchange', navigate);
if (demo) restore();
else {
  try {
    const session = await api('session');
    if (!emailToken && !expiredRecovery) ({ businesses, role } = session);
  } catch (error) { notice(error.message); }
}
navigate();
