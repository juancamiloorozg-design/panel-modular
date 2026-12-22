import { moduleKeys, moduleLabels, access, brandPalettes, businessSettings, businessDraftIssues, catalogFields, recordFields, validLogo, websiteDefaults, offerStatus, offerImageLimit, productImageLimit, offerImagesBudget, normalizeBranchWhatsapp, publicWebsite, validateWebsite, templateOptions, formatPersonName } from './model.js?v=oficio-mayusculas-30';
import { createStore, inactiveSubscription } from './store.js?v=oficio-nombre-24';
import { maxCsvLength, parseCatalogCsv } from './catalog-csv.js';
import { drawQr } from './qr.js';

const $ = selector => document.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
const symbols = { home: '▦', catalog: '▤', offers: '◇', branches: '⌖', settings: '⚙', website: '↗' };
const store = createStore(document.querySelector('meta[name="panel-server"]')?.content);
const { capabilities } = store;
const authLink = capabilities.emailAuth ? new URLSearchParams(location.hash.slice(1)) : new URLSearchParams();
const recoveryCode = capabilities.emailAuth ? new URLSearchParams(location.search).get('code') : null;
const expiredRecovery = authLink.get('type') === 'recovery' && !authLink.get('token') && !recoveryCode;
let emailToken = recoveryCode ?? authLink.get('token');
let authMode = recoveryCode ? 'reset' : emailToken ? (authLink.get('type') === 'recovery' ? 'reset' : 'confirm') :
  expiredRecovery ? 'recover' : 'login';
if (emailToken || authLink.has('access_token') || authLink.has('error')) {
  history.replaceState(null, '', location.pathname);
}
let role = '';
let saving = false;
let reviewedCsv = null;
let query = '';
let filter = 'all';
let section = 'home';
const main = $('#main');
const editor = $('#editor');
const current = store.current;
const subscriptionReadOnly = () => Boolean(store.subscription && store.subscription.state !== 'active');
const planLabels = { demo: 'Demo', basic: 'Basic', pro: 'Pro' };
const subscriptionStates = { active: 'Activa', suspended: 'Suspendida', expired: 'Vencida' };
const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
const visibleFields = business => catalogFields.flatMap((field, index) => business[field] ?
  [[business[field], recordFields[index]]] : []);
const status = item => '<span class="pill ' + (item.active ? 'active">Activo' : 'inactive">Inactivo') + '</span>';
const notice = (message, persistent = false) => {
  const target = editor.open ? $('#dialog-notice') : $('#notice');
  target.textContent = message;
  clearTimeout(notice.timer);
  if (!persistent) notice.timer = setTimeout(() => { target.textContent = ''; }, 4000);
};
const displayValue = (key, value) => ({ catalog: money.format(value), offers: value + ' %', branches: esc(value) })[key];
const pageTitle = (name, description, controls = '') =>
  '<div class="page-title"><div><h1>' + esc(name) + '</h1><p>' + esc(description) + '</p></div>' + controls + '</div>';
const recordAction = { catalog: 'Añadir al catálogo', offers: 'Añadir promoción', branches: 'Añadir sede' };
const newRecordButton = key => '<button class="primary" type="button" data-edit="">' + recordAction[key] + '</button>';
const defaultSummary = 'Gestiona el catálogo y la operación de tu negocio.';

function canManageWebsite(business) {
  return access(role, 'website') && (!capabilities.emailAuth || business?.canManageWebsite === true);
}

function setupGuide(business, labels, keys, active) {
  const canConfigure = canManageWebsite(business);
  const firstModule = keys.find(key => access(role, key));
  if (!keys.length) return '';
  const steps = [];
  if (firstModule) steps.push({
    title: 'Añade contenido', detail: 'Guarda un registro activo en ' + labels[firstModule] + ' para empezar.',
    href: '#' + firstModule, action: recordAction[firstModule], done: active > 0,
  });
  if (canConfigure) steps.push({
    title: 'Prepara tu catálogo web', detail: 'Elige qué verá el cliente y revisa la vista previa.',
    href: '#website', action: 'Configurar catálogo web', done: Boolean(business.website),
  });
  if (canConfigure && capabilities.publish) steps.push({
    title: 'Publica cuando esté listo', detail: 'Obtén el enlace que podrá leer la página del cliente.',
    href: '#website', action: 'Ir a publicación', done: Boolean(business.website?.key),
  });
  if (!steps.some(step => !step.done)) return '';
  return '<section class="card setup-guide" aria-labelledby="setup-title"><h2 id="setup-title">Empieza con Oficio</h2><ul>' +
    steps.map(step => '<li><div><strong>' + step.title + '</strong><p>' + esc(step.detail) + '</p></div>' +
      (step.done ? '<span class="setup-done">Completado</span>' : '<a class="text-action" href="' + step.href + '">' + step.action + ' <span aria-hidden="true">→</span></a>') +
      '</li>').join('') + '</ul></section>';
}

const editPencil = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m4 20 4.5-1 11-11a2.1 2.1 0 0 0-3-3l-11 11L4 20Zm10-13 3 3"/></svg>';

const fotosCatalogoCarnecol = new Map(Object.entries({
  "Lomo fino": "lomo-fino",
  "Punta de anca": "punta-de-anca",
  "Carne molida especial": "carne-molida",
  "Costilla de res": "costilla-de-res",
  "Chuleta ahumada": "chuleta-ahumada",
  "Costilla de cerdo": "costilla-de-cerdo",
  "Lomo de cerdo": "lomo-de-cerdo",
  "Pechuga de pollo": "pechuga-de-pollo",
  "Muslos de pollo": "muslos-de-pollo",
  "Pollo entero": "pollo-entero",
  "Chorizo": "chorizo",
  "Butifarra": "butifarra",
  "Filete de tilapia": "filete-de-tilapia",
  "Salmón en filete": "salmon-en-filete",
  "Tilapia entera": "tilapia-entera",
  "Camarones": "camarones",
  "Trucha entera": "trucha-entera",
  "Huevos AA x30": "huevos-aa",
  "Huevos A x12": "huevos-a",
  "Leche entera 1 L": "leche-entera",
  "Leche deslactosada 1 L": "leche-deslactosada",
  "Punta de anca (prueba)": "punta-de-anca"
}));

function productImage(business, item) {
  const original = esSitioCarnecol(business.siteUrl) && fotosCatalogoCarnecol.get(item?.name);
  return item?.image || (original ? tiendaCarnecolRevision + '/productos/' + original + '.webp' : '');
}

function recordStatus(item, key, editable) {
  const label = key === 'offers' ? offerStatus(item) : item.active ? 'Activo' : 'Inactivo';
  const style = key === 'offers' ? (label === 'Vigente' ? 'active' : 'inactive') : (item.active ? 'active' : 'inactive');
  if (!editable) return key === 'offers' ? '<span class="pill ' + style + '">' + label + '</span>' : status(item);
  const action = item.active ? 'Desactivar ' : 'Activar ';
  return '<button type="button" class="pill catalog-status-button ' + style +
    '" data-record-status="' + esc(item.id) + '" data-status-module="' + key + '" aria-label="' + esc(action + item.name) + '" title="' +
    esc(action + item.name) + '">' + label + '</button>';
}

function rowTable(business, key, entries, editable, compactActions = false) {
  const valueLabel = { catalog: 'Precio', offers: 'Descuento', branches: 'Horario' }[key];
  const detailLabel = { catalog: 'Categoría', offers: 'Descripción', branches: 'Dirección' }[key];
  const headers = key === 'catalog' ? visibleFields(business) : [];
  return '<div class="table-wrap" tabindex="0" role="region" aria-label="Tabla de registros"><table><thead><tr><th>Nombre</th><th>' + detailLabel + '</th><th>' + valueLabel + '</th>' +
    headers.map(([label]) => '<th>' + esc(label) + '</th>').join('') +
    (key === 'branches' ? '<th>WhatsApp</th>' : '') + '<th>Estado</th>' + (editable ? '<th><span class="sr">Acciones</span></th>' : '') + '</tr></thead><tbody>' +
    entries.map(item => {
      const photo = key === 'catalog' ? productImage(business, item) : '';
      return '<tr><td>' + (photo ? '<img loading="lazy" src="' + esc(photo) + '" width="40" height="40" alt="" style="object-fit:cover;border-radius:6px;vertical-align:middle;margin-right:8px">' : '') + '<strong>' + esc(item.name) + '</strong></td><td>' + esc(item.detail || '—') +
      '</td><td>' + displayValue(key, item.value) + '</td>' +
      headers.map(([, field]) => '<td>' + esc(item[field] || '—') + '</td>').join('') +
      (key === 'branches' ? '<td>' + esc(whatsappLocal(item.extra || (esSitioCarnecol(business.siteUrl) ? telefonosCarnecol[item.name] : '')) || '—') + '</td>' : '') +
      '<td>' + recordStatus(item, key, editable) + '</td>' +
      (editable ? '<td><button type="button" class="subtle' + (compactActions ? ' edit-icon' : '') +
        '" data-edit="' + esc(item.id) + '" data-edit-module="' + key + '" aria-label="Editar ' + esc(item.name) + '">' +
        (compactActions ? editPencil : 'Editar') + '</button></td>' : '') +
      '</tr>';
    }).join('') + '</tbody></table></div>';
}

function summary(business, labels) {
  const keys = moduleKeys.filter(key => business.modules[key]);
  const activeRecords = Object.fromEntries(moduleKeys.map(key => [
    key, business.modules[key] ? business[key].filter(item => key === 'offers' ? offerStatus(item) === 'Vigente' : item.active) : [],
  ]));
  const active = Object.values(activeRecords).reduce((count, items) => count + items.length, 0);
  const metrics = [
    ['catalog', 'Ítems activos', activeRecords.catalog.length, business.modules.catalog ? labels.catalog : 'Catálogo desactivado'],
    ['offers', 'Ofertas vigentes', activeRecords.offers.length, business.modules.offers ? labels.offers : 'Promociones desactivadas'],
    ['branches', 'Sedes activas', activeRecords.branches.length, business.modules.branches ? labels.branches : 'Sedes desactivadas'],
  ];
  const metricCards = metrics.map(([key, label, value, detail]) => {
    const link = keys.includes(key);
    return '<' + (link ? 'a href="#' + key + '"' : 'article') + ' class="card metric">' +
      '<span class="metric-icon icon-' + key + '" aria-hidden="true">' + (symbols[key] || '◈') + '</span>' +
      '<span class="metric-label">' + esc(label) + '</span><strong>' + esc(value) + '</strong><small>' + esc(detail) + '</small>' +
      (link ? '</a>' : '</article>');
  }).join('');
  const hero = '<section class="hero"><div class="hero-copy"><div class="hero-identity">' +
    (business.logo ? '<img class="hero-logo" data-business-logo hidden src="' + esc(business.logo) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '<span class="hero-logo hero-logo-fallback" aria-hidden="true">' + esc(initials(business.name)) + '</span><div>' +
    (business.industry ? '<p class="hero-industry">' + esc(business.industry) + '</p>' : '') +
    '<h1>' + esc(business.name) + '</h1></div></div><p class="hero-description">' + esc(business.summaryText || defaultSummary) + '</p>' +
    '<div class="hero-actions"><button type="button" class="hero-link" id="copy-business-summary">Copiar resumen para WhatsApp</button>' +
    (business.modules.catalog ? '<a class="hero-link hero-link-secondary" href="#catalog">Ver catálogo y precios</a>' : '') +
    (access(role, 'settings') ? '<a class="hero-link hero-link-secondary" href="#settings">Configuración</a>' : '') +
    '</div></div></section>';
  const table = '<section class="card"><div class="card-header"><div><h2>' + esc(labels.catalog) +
    '</h2><p>Registros activos</p></div>' + (business.modules.catalog ? '<a class="text-action" href="#catalog">Ver catálogo</a>' : '') + '</div>' +
    (activeRecords.catalog.length ? rowTable(business, 'catalog', activeRecords.catalog.slice(0, 5), access(role, 'catalog') && !subscriptionReadOnly(), true) :
      '<p class="empty">No hay ítems activos en el catálogo.</p>') + '</section>';
  const qr = '<section class="card settings-card qr-card"><h2>QR del sitio web</h2>' +
    (validLogo(business.siteUrl) ? '<canvas id="business-qr" role="img" aria-label="Código QR del sitio web de ' + esc(business.name) + '"></canvas>' +
      '<a class="qr-url" href="' + esc(business.siteUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(business.siteUrl) + '</a>' +
      '<button class="primary" id="download-qr" type="button">Descargar PNG</button>' :
      '<p class="field-help">Configura el sitio web del negocio para generar su código QR.</p>' +
      (access(role, 'settings') ? '<a class="text-action" href="#settings">Configurar sitio web</a>' : '')) + '</section>';
  return hero + '<div class="cards dashboard-metrics" aria-label="Indicadores del negocio">' + metricCards + '</div>' +
    '<div class="overview-grid with-sides">' + table + qr + '</div>' + setupGuide(business, labels, keys, active);
}

const telefonosCarnecol = {
  "7 de Abril": "573107384796",
  "Arenosa": "573147525999",
  "Arenosita": "573045571498",
  "Caribe Verde": "573104334387",
  "Cerdo Barato": "573146880378",
  "Cordialidad": "573104309961",
  "El Golf": "573054429955",
  "La 91": "573138859591",
  "La Playa": "573123275478",
  "Las Nieves": "573125949968",
  "Murillo": "573223950350",
  "Paraiso": "573134699547",
  "La 30": "573233129771",
  "San Felipe": "573045737731",
  "San José": "573203928785",
  "Silencio": "573137458997",
  "Villa Campestre": "573227500870",
  "Villa Carolina": "573138868409",
  "Alto Prado": "573104841581",
  "Boston": "573223092657",
  "El Recreo": "573104272160",
  "Las Mercedes": "573246803543",
  "Puerto Colombia": "573138870931",
  "Gaira": "573005397700",
  "Santa Marta Mercado": "573014621722",
  "Yucal": "573014621722"
};

function whatsappLocal(value) {
  return normalizeBranchWhatsapp(value)?.slice(2) ?? '';
}

const horarioCarnecol = '7:00 a. m. a 7:00 p. m.';

function sedeCarnecolSinHorario(sede) {
  return sede.value === 'Por confirmar' && sedesCarnecol.some(([name, detail]) =>
    sede.name === name && sede.detail === detail);
}

function collection(business, key, label) {
  const editable = access(role, key) && !subscriptionReadOnly();
  const actions = editable ? '<div class="section-actions">' +
    (key === 'catalog' ? '<button type="button" class="subtle" id="open-csv">Importar CSV</button>' : '') +
      (key === 'branches' && role === 'admin' && esSitioCarnecol(business.siteUrl) &&
        (!business.branches.length || business.branches.some(sedeCarnecolSinHorario))
        ? '<button type="button" class="subtle" id="import-carnecol-branches">' +
          (business.branches.length ? 'Aplicar horario a las sedes pendientes' : 'Cargar sedes de Carnecol') + '</button>' : '') +
      newRecordButton(key) + '</div>' : '';
  if (!business[key].length) {
    return pageTitle(label, 'Gestiona los registros de ' + business.name + '.', actions) +
      '<section class="card collection-empty"><h2>' + (key === 'catalog' ? 'Tu catálogo está vacío' : 'Todavía no hay ' + label.toLocaleLowerCase('es')) + '</h2>' +
      (editable ? '<p>Agrega registros para empezar.</p>' : '') + '</section>';
  }
  const entries = business[key].filter(item => {
    const matched = [item.name, item.detail, ...(key === 'catalog' ? visibleFields(business).map(([, field]) => item[field]) : [])].join(' ').toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es'));
    return matched && (filter === 'all' || item.active === (filter === 'active'));
  });
  return pageTitle(label, 'Consulta y organiza los registros de ' + business.name + '.', actions) +
    '<section class="card"><div class="toolbar"><input id="search" type="search" placeholder="Buscar por nombre o descripción" aria-label="Buscar registros" value="' + esc(query) +
    '"><select id="filter" aria-label="Filtrar por estado">' +
    [['all', 'Todos los estados'], ['active', 'Activos'], ['inactive', 'Inactivos']].map(([value, text]) =>
      '<option value="' + value + '"' + (filter === value ? ' selected' : '') + '>' + text + '</option>').join('') +
    '</select></div><div id="results">' +
    (entries.length ? rowTable(business, key, entries, editable) : '<p class="empty">Ningún registro coincide con la búsqueda y el estado seleccionados.</p>') +
    '</div></section>';
}

function input(label, name, value, attrs = '') {
  return '<label class="field">' + esc(label) + '<input name="' + name + '" value="' + esc(value) + '" ' + attrs + '></label>';
}

function settings(business) {
  const conectada = esSitioCarnecol(business.siteUrl) &&
    business.logo === tiendaCarnecolRevision + '/img/logo-carnecol.png';
  const labels = moduleLabels(business);
  const modules = [
    ['catalog', 'catalogLabel', 'Catálogo', 'Productos, servicios y precios', '▤'],
    ['offers', 'offersLabel', 'Promociones', 'Ofertas que puedes publicar', '◇'],
    ['branches', 'branchesLabel', 'Sedes', 'Ubicaciones y horarios del negocio', '⌖'],
  ];
  return pageTitle('Configuración', 'Dale a tu panel la identidad de tu negocio.') +
    '<form id="settings-form" class="customization settings-layout"><div class="settings-stack">' +
    '<section class="card settings-card settings-section" aria-labelledby="settings-identity">' +
      '<header><h2 id="settings-identity">Identidad y marca</h2><p>Estos cambios se reflejan en el resumen del negocio.</p></header>' +
      '<details' + (conectada ? '' : ' open') + '><summary>Editar identidad</summary><div style="margin-top:16px" class="fields">' +
      input('Nombre del negocio', 'name', business.name, 'required maxlength="90"') +
      input('Tipo de negocio', 'industry', business.industry, 'maxlength="90"') +
      input('Descripción en el resumen', 'summaryText', business.summaryText, 'maxlength="160" placeholder="Una frase sobre tu negocio"') +
      input('URL del logo', 'logo', business.logo, 'type="url" maxlength="500" pattern="https://.+" placeholder="https://…" aria-describedby="logo-help"') +
      '</div><p class="field-help" id="logo-help" role="status">Usa el enlace directo a una imagen PNG, JPG o WebP para el logo.</p>' +
      '<div class="settings-brand"><h3>Color de marca</h3><div class="settings-palette" role="group" aria-label="Colores de marca">' +
      brandPalettes.map(([hex, name]) => '<button type="button" data-brand-color="' + hex +
        '" class="settings-swatch" style="--swatch:' + hex + '"><span aria-hidden="true"></span>' + esc(name) + '</button>').join('') +
      '</div><div class="settings-color-value">' + input('Color personalizado', 'color', business.color, 'type="color"') +
      '<output id="settings-color-code" aria-label="Código hexadecimal"></output></div></div></details></section>' +
    '<section class="card settings-card settings-section" aria-labelledby="settings-contact">' +
      '<header><h2 id="settings-contact">Contacto y sitio web</h2><p>Datos de contacto del negocio y enlace para el código QR.</p></header><div class="fields">' +
      input('Correo', 'email', business.email, 'type="email" maxlength="90"') +
      input('WhatsApp o teléfono', 'phone', business.phone, 'type="tel" maxlength="90"') +
      input('Sitio web del negocio', 'siteUrl', business.siteUrl, 'type="url" maxlength="500" placeholder="https://tu-negocio.com" pattern="https://.+"') +
      '<div><button type="button" class="subtle" id="import-carnecol-identity">' + (conectada ? 'Actualizar desde la web' : 'Cargar identidad de la página') + '</button><p id="identity-import-status" role="status"></p></div>' +
      '</div></section>' +
    '<section class="card settings-card settings-section" aria-labelledby="settings-modules">' +
      '<header><h2 id="settings-modules">Menú del panel</h2><p>Activa los módulos que usas y cambia el nombre con el que aparecen.</p></header>' +
      '<div class="module-settings">' + modules.map(([key, name, label, detail, icon]) =>
        '<div class="settings-module"><label class="settings-module-title"><span class="settings-module-icon" aria-hidden="true">' + icon +
        '</span><span><strong>' + label + '</strong><small>' + detail + '</small></span><input type="checkbox" name="' + key + '"' +
        (business.modules[key] ? ' checked' : '') + ' aria-label="Mostrar ' + label + '"></label>' +
        input('Nombre de ' + label.toLowerCase() + ' en el menú', name, labels[key], (key === 'catalog' ? 'required ' : '') + 'maxlength="90"') + '</div>').join('') +
      '</div></section>' +
    '<section class="card settings-card settings-section" aria-labelledby="settings-fields">' +
      '<header><h2 id="settings-fields">Campos del catálogo</h2><p>Define detalles para tus fichas. Deja en blanco los campos que no uses.</p></header><div class="fields">' +
      catalogFields.map((key, index) => input('Campo personalizado ' + (index + 1), key, business[key],
        'maxlength="90" placeholder="' + ['Ej. Unidad de venta', 'Ej. Presentación', 'Ej. Peso'][index] + '"')).join('') +
      '</div></section>' +
    '<div class="settings-save"><button type="submit" class="primary">Guardar cambios</button></div></div>' +
    '<section class="card settings-card customization-preview settings-section" aria-labelledby="settings-preview-title">' +
      '<header><h2 id="settings-preview-title">Vista previa</h2><p>Así se verá tu panel con los cambios.</p></header>' +
      '<div class="settings-preview-shell"><div class="settings-preview-top"><span aria-hidden="true">▦</span> Resumen</div>' +
      '<div class="preview-brand"><div class="hero-identity">' +
      '<img data-business-logo hidden alt="" referrerpolicy="no-referrer"><span class="hero-logo-fallback" aria-hidden="true"></span>' +
      '<div><small id="preview-industry" class="hero-industry"></small><strong id="preview-business-name"></strong></div></div>' +
      '<p id="preview-description" class="hero-description"></p></div>' +
      '<ul class="preview-menu" id="preview-menu" aria-label="Menú de ejemplo"></ul></div>' +
    '</section></form>' + (capabilities.emailAuth ? teamSettings() : '');
}

const teamRoles = { owner: 'Administrador', editor: 'Editor', reader: 'Solo lectura' };
const teamRoleOptions = role => Object.entries(teamRoles).map(([key, name]) =>
  '<option value="' + key + '"' + (key === role ? ' selected' : '') + '>' + name + '</option>'
).join('');

function teamSettings() {
  return '<section class="card settings-card team-settings" aria-labelledby="team-title">' +
    '<header><h2 id="team-title">Equipo</h2><p>Gestiona quién puede entrar a ' + esc(current().name) + ' y qué puede hacer.</p></header>' +
    '<div class="team-invite-card"><h3>Crear usuario</h3>' +
    '<form id="team-invite" class="team-invite-form">' +
    input('Nombres', 'givenName', '', 'required maxlength="100" autocomplete="off"') +
    input('Apellidos', 'familyName', '', 'required maxlength="100" autocomplete="off"') +
    input('Correo del miembro', 'email', '', 'type="email" required maxlength="254" autocomplete="off" placeholder="nombre@empresa.com"') +
    '<label class="field">Rol<select name="role">' + teamRoleOptions('editor') + '</select></label>' +
    '<button type="submit" class="primary">Crear usuario</button></form>' +
    '<details class="team-role-help"><summary>Qué puede hacer cada rol</summary><dl>' +
    '<dt>Administrador</dt><dd>Gestiona el negocio, su equipo y la conexión a la web.</dd>' +
    '<dt>Editor</dt><dd>Edita los módulos habilitados del negocio.</dd>' +
    '<dt>Solo lectura</dt><dd>Consulta los registros del negocio.</dd></dl></details>' +
    '<p id="team-status" class="team-status" role="status"></p></div>' +
    '<div class="team-list-heading"><h3>Usuarios del negocio</h3><span id="team-count"></span></div>' +
    '<div id="team-members" aria-busy="true">Cargando equipo…</div></section>';
}

function showTeamMembers(container, members) {
  const active = members.filter(member => member.status === 'active').length;
  $('#team-count').textContent = active + (active === 1 ? ' miembro' : ' miembros');
  container.innerHTML = members.map(member => {
    const status = { active: 'Activo', pending: 'Pendiente', expired: 'Vencida' }[member.status];
    const role = member.editable && member.status === 'active'
      ? '<label class="field">Rol<select name="role" aria-label="Rol de ' + esc(member.email) + '">' + teamRoleOptions(member.role) + '</select></label>'
      : '<span class="team-fixed-role">' + esc(teamRoles[member.role]) + '</span>';
    return '<form class="team-member"><input type="hidden" name="email" value="' + esc(member.email) + '">' +
      '<div class="team-member-info"><strong>' + esc(member.email) + '</strong><div class="team-member-status">' +
      '<span class="pill team-' + esc(member.status) + '">' + esc(status) + '</span>' +
      (member.editable ? '' : '<small>Acceso protegido</small>') + '</div></div>' + role +
      '<div class="team-member-actions">' +
      (member.editable && member.status === 'active' ? '<button type="submit" class="subtle" value="role">Guardar rol</button>' : '') +
      (member.editable ? '<button type="submit" class="subtle team-remove" value="remove">Retirar acceso</button>' : '') +
      '</div></form>';
  }).join('') || '<p class="empty">Todavía no hay miembros ni invitaciones.</p>';
  container.setAttribute('aria-busy', 'false');
}

function showTemporaryPassword(email, password) {
  editor.dataset.mode = 'credentials';
  editor.innerHTML = '<section class="share-dialog"><div class="dialog-header"><h2>Usuario creado</h2>' +
    '<button type="button" class="subtle" data-close aria-label="Cerrar">×</button></div>' +
    '<p>Entrega la contraseña temporal a ' + esc(email) + ' por un canal privado. Tendrá que cambiarla al ingresar. Solo se muestra ahora.</p>' +
    '<label class="field">Contraseña temporal<input readonly id="team-temp-password" value="' + esc(password) + '"></label>' +
    '<button type="button" class="primary" id="team-copy-password">Copiar contraseña</button></section>';
  editor.querySelector('#team-copy-password').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(password);
      editor.querySelector('#team-copy-password').textContent = 'Contraseña copiada';
    } catch {
      editor.querySelector('#team-temp-password').select();
    }
  });
  editor.addEventListener('close', () => {
    if (editor.dataset.mode === 'credentials') editor.replaceChildren();
  }, { once: true });
  editor.showModal();
}

async function loadTeam(business, container) {
  try {
    const data = await store.getTeam(business.id);
    if (container.isConnected) showTeamMembers(container, data.members);
  } catch (error) {
    if (container.isConnected) {
      container.textContent = error.message;
      container.setAttribute('aria-busy', 'false');
    }
  }
}

const tiendaCarnecolRevision = 'https://carnecol-revision.vercel.app';
const dominiosCarnecol = new Set([
  tiendaCarnecolRevision, 'https://carnecolsas.com', 'https://www.carnecolsas.com',
  'https://carnecol-tienda.vercel.app',
]);
const coloresIdentidad = ['principal', 'oscuro', 'acento', 'texto', 'superficie'];
let identidadCarnecolPendiente;

function esSitioCarnecol(valor) {
  try {
    const url = new URL(valor);
    return dominiosCarnecol.has(url.origin) && url.pathname === '/' &&
      !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

function leerIdentidadCarnecol() {
  identidadCarnecolPendiente ??= fetch(tiendaCarnecolRevision + '/identidad-oficio.json', {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(7000),
  }).then(async response => {
    if (!response.ok) throw new Error('Identidad no disponible');
    const identidad = await response.json();
    if (identidad.version !== 1 || identidad.logo !== '/img/logo-carnecol.png' ||
        !coloresIdentidad.every(key => /^#[0-9a-f]{6}$/i.test(identidad.colores?.[key] ?? ''))) {
      throw new Error('Identidad inválida');
    }
    return identidad;
  }).catch(error => {
    identidadCarnecolPendiente = undefined;
    throw error;
  });
  return identidadCarnecolPendiente;
}

function aplicarPaletaCarnecol(colores) {
  const logo = $('#panel-business-logo');
  const marcaOficio = $('#panel-oficio-logo');
  const credito = $('#panel-credit');
  document.documentElement.toggleAttribute('data-carnecol', Boolean(colores));
  if (logo && marcaOficio && credito) {
    if (colores) logo.src = tiendaCarnecolRevision + '/img/logo-carnecol.png';
    logo.hidden = !colores;
    marcaOficio.hidden = Boolean(colores);
    credito.hidden = !colores;
  }
  document.title = colores ? 'Carnecol · Panel administrativo' : 'Oficio';
  const favicon = $('#panel-favicon');
  if (favicon) {
    favicon.type = colores ? 'image/png' : 'image/svg+xml';
    favicon.href = colores ? tiendaCarnecolRevision + '/icon.png' : './oficio-favicon.svg';
  }

  const estilo = document.documentElement.style;
  for (const key of coloresIdentidad) {
    if (colores?.[key]) estilo.setProperty('--oficio-marca-' + key, colores[key]);
    else estilo.removeProperty('--oficio-marca-' + key);
  }
}

async function importarIdentidadCarnecol(form) {
  const sitio = form.elements.siteUrl.value.trim();
  const estado = form.querySelector('#identity-import-status');
  if (!esSitioCarnecol(sitio)) {
    estado.textContent = 'Ingresa la dirección de la tienda de Carnecol.';
    return;
  }
  const colorAnterior = form.elements.color.value;
  const logoAnterior = form.elements.logo.value;
  estado.textContent = 'Cargando el logo y los colores…';
  try {
    const identidad = await leerIdentidadCarnecol();
    if (!form.isConnected || form.elements.siteUrl.value.trim() !== sitio ||
        form.elements.color.value !== colorAnterior || form.elements.logo.value !== logoAnterior) return;
    form.elements.logo.value = tiendaCarnecolRevision + identidad.logo;
    form.elements.color.value = identidad.colores.principal;
    document.documentElement.style.setProperty('--accent', identidad.colores.principal);
    aplicarPaletaCarnecol(identidad.colores);
    updateSettingsPreview(form, true);
    estado.textContent = 'Identidad aplicada a la vista previa. Guarda los cambios para conservarla.';
  } catch {
    if (form.isConnected && form.elements.siteUrl.value.trim() === sitio) {
      estado.textContent = 'No se pudo cargar la identidad. Puedes reintentar.';
    }
  }
}

function updateSettingsPreview(form, refreshLogo = false) {
  const values = Object.fromEntries(new FormData(form));
  const preview = form.querySelector('.customization-preview');
  preview.style.setProperty('--accent', values.color);
  $('#settings-color-code').textContent = values.color.toUpperCase();
  const name = values.name.trim() || 'Tu negocio';
  $('#preview-business-name').textContent = name;
  $('#preview-industry').textContent = values.industry.trim();
  $('#preview-description').textContent = values.summaryText.trim() || defaultSummary;
  preview.querySelector('.hero-logo-fallback').textContent = initials(name);
  for (const swatch of form.querySelectorAll('[data-brand-color]')) {
    swatch.setAttribute('aria-pressed', String(swatch.dataset.brandColor.toLowerCase() === values.color.toLowerCase()));
  }
  if (refreshLogo) {
    const logo = preview.querySelector('[data-business-logo]');
    const source = values.logo.trim();
    logo.hidden = true;
    logo.nextElementSibling.hidden = false;
    const logoHelp = $('#logo-help');
    logoHelp.textContent = 'Usa el enlace directo a una imagen PNG, JPG o WebP para el logo.';
    if (!validLogo(source)) logo.removeAttribute('src');
    else if (logo.getAttribute('src') !== source) logo.setAttribute('src', source);
    else if (logo.complete && logo.naturalWidth > 0) {
      logo.hidden = false;
      logo.nextElementSibling.hidden = true;
    } else if (logo.complete) logoHelp.textContent = 'No se pudo cargar el logo. Revisa que el enlace abra directamente una imagen.';
  }
  const labels = moduleLabels(Object.fromEntries(['catalogLabel', 'offersLabel', 'branchesLabel'].map(key => [key, values[key].trim()])));
  $('#preview-menu').innerHTML = ['Resumen', ...moduleKeys.filter(key => values[key]).map(key => labels[key]), 'Configuración', 'Conectar sitio web']
    .map(label => '<li>' + esc(label) + '</li>').join('');
}

function websitePreview(site) {
  function cards(title, rows, details, includeImage = false) {
    if (!rows) return '';
    return '<section class="web-section"><h3>' + esc(title) + '</h3><div class="web-items">' +
      (rows.length ? rows.map(row => '<article>' + (includeImage && row.image ? '<img class="offer-preview" src="' + esc(row.image) + '" alt="">' : '') + '<strong>' + esc(row.name) + '</strong>' +
        details(row).filter(Boolean).map(value => '<span>' + esc(value) + '</span>').join('') +
        '</article>').join('') : '<p>Sin registros activos.</p>') + '</div></section>';
  }
  return '<div class="web-sample ' + (site.layout === 'list' ? 'web-list' : 'web-cards') + '">' +
    '<div class="web-sample-title">' + (site.logo ? '<img data-business-logo hidden src="' + esc(site.logo) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '<div><h2>' + esc(site.headline) + '</h2>' + (site.intro ? '<p>' + esc(site.intro) + '</p>' : '') + '</div></div>' +
    (site.catalog ? cards(site.catalog.title, site.catalog.items, item =>
      [item.category, money.format(item.price), ...item.fields.map(field => field.label + ': ' + field.value)]) : '') +
    cards(site.labels.offers, site.offers, item => [item.description, item.discount + ' % de descuento'], true) +
    cards(site.labels.branches, site.branches, item => [item.address, item.hours, item.whatsapp]) + '</div>';
}

function websiteSettings(business) {
  const settings = { ...websiteDefaults, ...business.website };
  const labels = moduleLabels(business);
  const publicationOrigin = ['/admin', '/admin/'].includes(location.pathname) && carnecolAccess
    ? 'https://carnecol-oficio.vercel.app' : location.origin;
  const publication = settings.key ? publicationOrigin + '/api/public/website/' + encodeURIComponent(settings.key) : '';
  const embed = publication && capabilities.embed ? '<script src="' + publicationOrigin + '/embed.js" data-catalogo="' + settings.key + '"></script>' : '';
  const toggles = [
    ['catalog', labels.catalog], ['offers', labels.offers], ['branches', labels.branches],
    ['customFields', 'Campos personalizados del catálogo'],
  ];
  return pageTitle('Conectar sitio web', 'Revisa tu catálogo y comparte el enlace con quien administra tu página.') +
    '<form id="website-form"><section class="card settings-card"><h2>Contenido y presentación</h2>' +
    '<div class="fields">' + input('Título público', 'headline', settings.headline, 'maxlength="90" placeholder="Nombre del negocio"') +
    input('Descripción pública', 'intro', settings.intro, 'maxlength="280"') +
    '<label class="field">Diseño de la vista previa<select name="layout">' +
    '<option value="cards"' + (settings.layout === 'cards' ? ' selected' : '') + '>Tarjetas</option>' +
    '<option value="list"' + (settings.layout === 'list' ? ' selected' : '') + '>Lista</option></select></label></div>' +
    '<p>El logo y el color se toman de <a class="text-action" href="#settings">Configuración</a>.</p><div class="checks">' +
    toggles.map(([key, label]) => '<label><input type="checkbox" name="' + key + '"' +
      (settings[key] ? ' checked' : '') + '> ' + esc(label) + '</label>').join('') + '</div>' +
    (capabilities.publish ? '<div class="website-publish"><label><input type="checkbox" name="publish"' + (publication ? ' checked' : '') +
      '> Publicar catálogo web</label><p>Cualquier persona con el enlace podrá ver los registros activos que selecciones.</p></div>' : '') +
    '<div class="website-actions"><button class="primary">Guardar cambios del sitio</button></div></section></form>' +
    '<section class="card settings-card website-block"><h2 class="preview-label">Vista previa del sitio</h2>' +
    '<div id="website-preview">' + websitePreview(publicWebsite(business, settings)) + '</div></section>' +
    '<section class="card settings-card website-block"><div class="integration-heading"><h2>Conexión con la web</h2>' +
    '<span class="pill ' + (publication ? 'active">Publicado' : capabilities.publish ? 'inactive">Sin publicar' : 'inactive">Demostración') + '</span></div>' +
    (!capabilities.publish ? '<p>Puedes descargar un archivo JSON con los cambios guardados en este navegador.</p>' :
      publication ? '<p>Copia el enlace para conectarlo con la web. Una vez conectado, los datos se actualizan al guardar en Oficio.</p>' +
        '<pre class="integration-code"><code id="publication-url">' + esc(publication) + '</code></pre>' +
        '<button class="primary" type="button" data-copy-website="publication-url">Copiar enlace</button>' +
        (embed ? '<details class="embed-details"><summary>Código para insertar en una página HTML</summary><pre class="integration-code"><code id="publication-embed">' + esc(embed) + '</code></pre>' +
          '<button class="subtle" type="button" data-copy-website="publication-embed">Copiar código</button></details>' : '') +
        '<p>Para revocar el enlace, desmarca «Publicar catálogo web» y guarda los cambios.</p>' :
        '<p>Marca «Publicar catálogo web» y guarda los cambios para generar el enlace.</p>') +
    '<button class="subtle" type="button" id="download-website">Descargar catálogo (JSON)</button></section>';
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

const dibujosMenu = {
  home: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  catalog: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h6"/>',
  offers: '<path d="M3 4h8l10 10-7 7L3 10z"/><circle cx="7.5" cy="8" r="1"/>',
  branches: '<path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 3v6M16 9v6M10 15v6"/>',
  website: '<path d="M13 5h6v6m0-6-8 8m-1-7H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4"/>',
};

function renderNavigation(allowed, labels) {
  const desktop = {
    ...labels,
    catalog: ['Productos', 'Catálogo'].includes(labels.catalog) ? 'Catálogo y precios' : labels.catalog,
    branches: labels.branches === 'Sedes' ? 'Sedes y horarios' : labels.branches,
  };
  const mobile = { home: 'Resumen', catalog: labels.catalog === 'Productos' ? 'Catálogo' : labels.catalog,
    branches: labels.branches, settings: 'Config.' };
  const link = (key, label) => {
    const dibujo = dibujosMenu[key];
    const icono = dibujo
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + dibujo + '</svg>'
      : symbols[key];
    return '<a href="#' + (key === 'home' ? 'inicio' : key) + '" aria-label="' + esc(desktop[key]) + '"' +
    (key === section ? ' aria-current="page"' : '') + '><span aria-hidden="true">' + icono + '</span>' +
      '<span class="nav-label">' + esc(label) + '</span></a>';
  };
  const configuracion = allowed.filter(key => key === 'settings' || key === 'website');
  const operacion = allowed.filter(key => !configuracion.includes(key));
  $('#nav').innerHTML = operacion.map(key => link(key, desktop[key])).join('') +
    (operacion.length && configuracion.length ? '<hr class="nav-divider">' : '') +
    configuracion.map(key => link(key, desktop[key])).join('');
  const extra = allowed.filter(key => !Object.hasOwn(mobile, key));
  $('#mobile-nav').hidden = false;
  $('#mobile-nav').innerHTML = allowed.filter(key => Object.hasOwn(mobile, key)).map(key => link(key, mobile[key])).join('') +
    (extra.length ? '<details class="more-nav"><summary' + (extra.includes(section) ? ' class="more-current"' : '') +
      '><span aria-hidden="true">⋯</span><span>Más</span></summary><div>' +
      extra.map(key => link(key, desktop[key])).join('') + '</div></details>' : '');
}

function loginPasswordField(attributes) {
  return '<div class="field"><label for="login-password">Contraseña</label>' +
    '<span class="login-password-control"><input id="login-password" name="password" type="password" required ' + attributes + '>' +
    '<button type="button" class="subtle login-password-toggle" data-toggle-password aria-controls="login-password" ' +
    'aria-label="Visibilidad de la contraseña" aria-pressed="false" title="Mostrar contraseña">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">' +
    '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z"/><circle cx="12" cy="12" r="2.5"/>' +
    '<path class="password-eye-slash" d="m4 4 16 16" stroke-linecap="round"/></svg></button></span></div>';
}

const carnecolAccess = location.hostname === 'carnecol-oficio.vercel.app' ||
  (['/admin', '/admin/'].includes(location.pathname) &&
    ['carnecolsas.com', 'www.carnecolsas.com', 'carnecol-tienda-five.vercel.app'].includes(location.hostname));
const carnecolAccessLogo = carnecolAccess
  ? '<img class="carnecol-access-logo" src="' + tiendaCarnecolRevision +
    '/img/logo-carnecol.png" alt="Carnecol" width="180" height="74" referrerpolicy="no-referrer">'
  : '';

function render() {
  ({ role } = store);
  $('.shell').classList.toggle('carnecol-access', carnecolAccess && (!role || store.mustChangePassword));
  const subscription = role ? store.subscription : null;
  const readOnly = subscriptionReadOnly();
  const badge = $('#subscription-badge');
  badge.hidden = !subscription;
  $('#sidebar-plan').hidden = !subscription;
  $('#mobile-nav').hidden = true;
  if (subscription) {
    const plan = 'Plan ' + planLabels[subscription.plan];
    const state = subscriptionStates[subscription.state];
    badge.textContent = plan + ' · ' + state;
    $('#sidebar-plan-label').textContent = plan;
    $('#sidebar-plan-state').textContent = state;
    $('#sidebar-plan-state').className = 'pill ' + (readOnly ? 'inactive' : 'active');
    badge.classList.toggle('active', !readOnly);
    badge.classList.toggle('inactive', readOnly);
  }
  $('#subscription-notice').hidden = !readOnly;
  if (store.mustChangePassword) {
    $('.shell').classList.add('signed-out');
    main.innerHTML = '<form id="initial-password" class="card settings-card">' + carnecolAccessLogo +
      '<h1>Cambia tu contraseña temporal</h1>' +
      '<p>Elige una contraseña personal de al menos 12 caracteres para entrar al panel.</p>' +
      input('Contraseña temporal', 'previousPassword', '', 'type="password" autocomplete="current-password" required maxlength="72"') +
      input('Contraseña nueva', 'password', '', 'type="password" autocomplete="new-password" required minlength="12" maxlength="72"') +
      input('Confirma la contraseña nueva', 'confirmation', '', 'type="password" autocomplete="new-password" required minlength="12" maxlength="72"') +
      '<button type="submit" class="primary">Cambiar contraseña</button>' +
      '<button type="button" class="subtle" id="cancel-initial-password">Volver a ingresar</button></form>';
    return;
  }
  if (!role && capabilities.emailAuth) {
    $('.shell').classList.add('signed-out');
    const reset = authMode === 'reset';
    const confirm = authMode === 'confirm';
    const recovery = authMode === 'recover';
    const headings = { login: carnecolAccess ? 'Ingresar a Carnecol' : 'Ingresar a Oficio', signup: 'Crear cuenta', recover: 'Recuperar contraseña',
      confirm: 'Confirmar correo', reset: 'Cambiar contraseña' };
    const passwords = !confirm && !recovery ?
      loginPasswordField('minlength="12" maxlength="72" autocomplete="' +
        (authMode === 'login' ? 'current-password' : 'new-password') + '"') : '';
    main.innerHTML = '<form id="login" class="card settings-card">' + carnecolAccessLogo + '<h1>' + headings[authMode] + '</h1>' +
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
      loginPasswordField('maxlength="256" autocomplete="current-password"') +
      '<button class="primary">Iniciar sesión</button></form>';
    return;
  }
  $('.shell').classList.remove('signed-out');
  const business = current();
  const { businesses } = store;
  const account = $('#account-identity');
  if (account) {
    account.hidden = !store.accountEmail;
    $('#account-email').textContent = store.accountName || 'Mi cuenta';
    $('#account-role').textContent = business ? store.modeLabel : 'Cuenta de Oficio';
  }
  const multipleBusinesses = businesses.length > 1;
  $('#business-picker').hidden = !multipleBusinesses;
  $('#business-name').hidden = !business || multipleBusinesses;
  $('#business-name').textContent = business?.name ?? '';
  if (!business) {
    $('#business').innerHTML = '';
    $('#nav').innerHTML = '';
    $('#create-business').hidden = false;
    $('#download-business').hidden = true;
    $('#logout').hidden = false;
    $('#mode').textContent = 'Cuenta de Oficio';
    $('#breadcrumb-business').textContent = 'Oficio';
    $('#breadcrumb-section').textContent = 'Nuevo negocio';

    main.innerHTML = pageTitle('Configura tu negocio', 'Crea tu espacio para guardar tus datos y conectar tu catálogo.') +
      '<section class="card collection-empty"><h2>Crea tu negocio</h2><p>Empieza desde cero o elige una plantilla que puedas adaptar a tu actividad.</p>' +
      '<button class="primary" type="button" data-create-business>Crear negocio</button></section>';
    return;
  }
  const labels = { home: 'Resumen', ...moduleLabels(business), settings: 'Configuración', website: 'Conectar sitio web' };
  const allowed = ['home', ...moduleKeys.filter(key => business.modules[key]), ...(access(role, 'settings') ? ['settings'] : []), ...(canManageWebsite(business) ? ['website'] : [])];
  if (!allowed.includes(section)) section = 'home';
  document.documentElement.style.setProperty('--accent', business.color);
  const esCarnecol = esSitioCarnecol(business.siteUrl) && business.logo === tiendaCarnecolRevision + '/img/logo-carnecol.png';
  if (esCarnecol) {
    if (!document.documentElement.hasAttribute('data-carnecol')) aplicarPaletaCarnecol({ principal: business.color });
    leerIdentidadCarnecol().then(({ colores }) => {
      const negocio = current();
      if (negocio?.id === business.id && negocio.siteUrl === business.siteUrl && negocio.logo === business.logo) {
        aplicarPaletaCarnecol({ ...colores, principal: negocio.color });
      }
    }).catch(() => {});
  } else {
    aplicarPaletaCarnecol(null);
  }
  $('#business').innerHTML = multipleBusinesses ? businesses.map(item =>
    '<option value="' + esc(item.id) + '"' + (business.id === item.id ? ' selected' : '') + '>' + esc(item.name) + '</option>').join('') : '';
  renderNavigation(allowed, labels);
  $('#breadcrumb-business').textContent = business.name;
  $('#breadcrumb-section').textContent = labels[section];

  $('#mode').textContent = store.modeLabel;
  $('#logout').hidden = !capabilities.logout;
  $('#create-business').hidden = true;
  $('#download-business').hidden = true;
  main.innerHTML = section === 'home' ? summary(business, labels) : section === 'settings' ? settings(business) :
    section === 'website' ? websiteSettings(business) : collection(business, section, labels[section]);
  if (section === 'settings') {
    updateSettingsPreview($('#settings-form'), true);
    const members = $('#team-members');
    if (members) void loadTeam(business, members);
  }
  if ($('#business-qr')) drawQr($('#business-qr'), business.siteUrl);
  if (readOnly) {
    for (const control of main.querySelectorAll('#settings-form :is(input, select, textarea, button), #website-form :is(input, select, textarea, button)')) {
      control.disabled = true;
    }
  }
}

function openBusinessForm() {
  editor.innerHTML = '<form id="entry-form" class="new-business-form" novalidate><div class="dialog-header"><h2>Crear negocio</h2>' +
    '<button type="button" class="subtle" data-close aria-label="Cerrar">✕</button></div>' +
    input('Nombre del negocio', 'name', '', 'required maxlength="90" autofocus placeholder="Por ejemplo, Estudio Norte" aria-describedby="dialog-notice"') +
    '<fieldset class="template-options"><legend>¿Cómo quieres empezar?</legend>' + templateOptions.map((option, index) =>
      '<label><input type="radio" name="template" value="' + option.value + '"' + (index === 0 ? ' checked' : '') + '>' +
      '<span><strong>' + option.label + '</strong><small>' + option.detail + '</small></span></label>').join('') + '</fieldset>' +
    '<div id="dialog-notice" role="status"></div><div class="dialog-actions"><button class="primary">Crear negocio</button></div></form>';
  editor.dataset.mode = 'business';
  editor.showModal();
}

function openCsv() {
  const business = current();
  reviewedCsv = null;
  editor.dataset.mode = 'csv';
  editor.dataset.businessId = business.id;
  editor.dataset.version = business.version ?? '';
  editor.classList.add('wide-dialog');
  editor.innerHTML = '<form id="entry-form" class="csv-form"><div class="dialog-header"><h2>Importar catálogo CSV</h2>' +
    '<button type="button" class="subtle" data-close aria-label="Cerrar">×</button></div>' +
    '<p>Agrega ítems al catálogo de ' + esc(business.name) + '. Revisa las filas antes de importar.</p>' +
    '<label class="field">Archivo CSV<input id="csv-file" type="file" accept=".csv,text/csv"></label>' +
    '<label class="field">O pega las filas<textarea id="csv-text" rows="5" spellcheck="false" ' +
    'placeholder="nombre,categoria,precio,estado&#10;Consulta,Servicios,45000,activo"></textarea></label>' +
    '<p class="field-help">Usa precios enteros en pesos y el estado activo o inactivo.</p>' +
    '<div id="csv-preview" hidden></div><div id="dialog-notice" role="status"></div>' +
    '<div class="dialog-actions"><button type="button" class="subtle" id="review-csv">Previsualizar</button>' +
    '<button type="submit" class="primary" id="confirm-csv" disabled>Importar ítems</button></div></form>';
  editor.showModal();
}

function resetCsvPreview() {
  reviewedCsv = null;
  $('#csv-preview').hidden = true;
  $('#confirm-csv').disabled = true;
  $('#dialog-notice').textContent = '';
}

function previewCsv() {
  resetCsvPreview();
  const source = $('#csv-text').value;
  try {
    const rows = parseCatalogCsv(source);
    if (current().catalog.length + rows.length > 500) throw new Error('El catálogo admite hasta 500 registros en total.');
    const visibleRows = rows.slice(0, 15);
    $('#csv-preview').innerHTML = '<h3>' + rows.length + (rows.length === 1 ? ' ítem listo para importar' : ' ítems listos para importar') + '</h3>' +
      (visibleRows.length < rows.length ? '<p>Se muestran las primeras ' + visibleRows.length + ' filas del lote.</p>' : '') +
      rowTable(current(), 'catalog', visibleRows, false);
    $('#csv-preview').hidden = false;
    $('#confirm-csv').disabled = false;
    reviewedCsv = source;
  } catch (error) { notice(error.message, true); }
}

async function confirmCsv(form) {
  if (reviewedCsv === null || reviewedCsv !== $('#csv-text').value) {
    notice('Previsualiza las filas antes de importarlas.', true);
    return;
  }
  await saveForm(form, async () => {
    const { count, persisted } = await store.importCatalog(reviewedCsv, editor.dataset.businessId, Number(editor.dataset.version));
    editor.close();
    render();
    const result = count === 1 ? 'Se importó 1 ítem.' : 'Se importaron ' + count + ' ítems.';
    notice(result + (persisted ? '' : ' Los cambios están disponibles durante esta visita.'));
  });
}

const sedesCarnecol = [
  ["7 de Abril","Calle 51B #9 Sur-24, Barranquilla"],
  ["Arenosa","Carrera 43 #69-176, Barranquilla"],
  ["Arenosita","Carrera 43 #69-158, Barranquilla"],
  ["Caribe Verde","Carrera 9G #110-187 (Local 20/21), Barranquilla"],
  ["Cerdo Barato","Calle 84 #43B-54, Barranquilla"],
  ["Cordialidad","Calle 47 #16-96, Barranquilla"],
  ["El Golf","Carrera 64 #81-62, Barranquilla"],
  ["La 91","Carrera 43 #90-76, Barranquilla"],
  ["La Playa","Carrera 10 #92-6 (Local 1), Barranquilla"],
  ["Las Nieves","Calle 26 #19-04, Barranquilla"],
  ["Murillo","Calle 45 #7G-14, Barranquilla"],
  ["Paraiso","Carrera 76B #80-5 (Local 1), Barranquilla"],
  ["La 30","Carrera 40 #30-13, Barranquilla"],
  ["San Felipe","Calle 70C #24C-53, Barranquilla"],
  ["San José","Carrera 21 #41-61, Barranquilla"],
  ["Silencio","Calle 75B #26C-72 (Local 1), Barranquilla"],
  ["Villa Campestre","Calle 3A #25-203 (Local 4, Lote 7B), Barranquilla"],
  ["Villa Carolina","Carrera 65 #86-191 (Local 104), Barranquilla"],
  ["Alto Prado","Calle 79 con Carrera 50-71, Barranquilla"],
  ["Boston","Carrera 44 #58-02, Barranquilla"],
  ["El Recreo","Calle 51 #41-59, Barranquilla"],
  ["Las Mercedes","Carrera 38 #76-11, Barranquilla"],
  ["Puerto Colombia","Carrera 10 #4-81, Puerto Colombia"],
  ["Gaira","Calle 6 #11-32, Santa Marta"],
  ["Santa Marta Mercado","Calle 12 #8-79, Santa Marta"],
  ["Yucal","Carrera 66 #41-25, Santa Marta"],
];

async function importarSedesCarnecol(boton) {
  const negocio = current();
  if (!negocio || role !== 'admin' || !esSitioCarnecol(negocio.siteUrl) ||
      subscriptionReadOnly() || saving) return;

  const existentes = negocio.branches;
  const pendientes = existentes.filter(sedeCarnecolSinHorario).length;
  if (existentes.length && !pendientes) return;

  boton.disabled = true;
  saving = true;
  try {
    const branches = existentes.length ? existentes.map(sede =>
      sedeCarnecolSinHorario(sede) ? { ...sede, value: horarioCarnecol } : sede
    ) : sedesCarnecol.map(([name, detail]) => ({
      id: crypto.randomUUID(), name, detail, value: horarioCarnecol, active: true,
      extra: '', extraTwo: '', extraThree: '',
    }));
    await store.saveBusiness({ ...negocio, branches }, 'branches', negocio.version);
    render();
    notice(existentes.length ? 'Se actualizó el horario de ' + pendientes + ' sedes.' :
      'Se cargaron ' + branches.length + ' sedes de Carnecol.');
  } catch (error) {
    notice(error.message, true);
  } finally {
    saving = false;
    boton.disabled = false;
  }
}

function downloadQr() {
  const canvas = $('#business-qr');
  const name = current().name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  canvas.toBlob(blob => {
    if (!blob) { notice('No se pudo descargar el QR. Vuelve a intentarlo.'); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = (name || 'oficio') + '-qr.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

async function createBusiness(form) {
  const values = new FormData(form);
  const name = String(values.get('name') ?? '').trim();
  const template = values.get('template');
  const [issue] = Object.entries(businessDraftIssues(name, template));
  if (issue) {
    const [field, message] = issue;
    const control = form.querySelector('[name="' + field + '"]');
    control.setAttribute('aria-invalid', 'true');
    control.focus();
    notice(message, true);
    return;
  }
  await saveForm(form, async () => {
    const persisted = await store.createBusiness(name, template);
    editor.close();
    openSection('home');
    notice(persisted ? 'Negocio creado. Ya puedes personalizarlo.' : 'Negocio creado para esta visita.');
  });
}

async function copyBusinessSummary() {
  const summary = store.shareText();
  if (!summary) return;
  try {
    await navigator.clipboard.writeText(summary);
    notice('Resumen copiado. Ya puedes pegarlo en WhatsApp.');
  } catch {
    editor.innerHTML = '<section class="share-dialog"><div class="dialog-header"><h2>Resumen para WhatsApp</h2>' +
      '<button type="button" class="subtle" data-close aria-label="Cerrar">×</button></div>' +
      '<label class="field">Selecciona y copia el texto<textarea rows="7" readonly autofocus></textarea></label></section>';
    editor.dataset.mode = 'share';
    const field = editor.querySelector('textarea');
    field.value = summary;
    editor.showModal();
    field.select();
  }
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

const bogotaDate = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Bogota',
});
const offerShortMonth = new Intl.DateTimeFormat('es-CO', { month: 'short', timeZone: 'UTC' });

function offerControl(kind, label, name, value, disabled) {
  const icon = kind === 'date'
    ? '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>'
    : '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
  return '<details class="offer-picker"><summary class="offer-picker-summary" aria-label="' + label + '">' +
    '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">' +
    icon + '</svg><span data-offer-value></span></summary>' +
    '<input type="' + kind + '" name="' + name + '" value="' + esc(value) + '" aria-label="' + label + '"' +
    (disabled ? ' disabled' : ' required') + '></details>';
}

function offerDateFields(label, key, timestamp, fallbackHour, isNew) {
  const [date, time = fallbackHour + ':00'] = (timestamp || '').split('T');
  const undated = !date && !(isNew && key === 'starts');
  const today = Object.fromEntries(bogotaDate.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const fallbackDate = today.year + '-' + today.month + '-' + today.day;
  return '<fieldset class="offer-date" data-offer-schedule><legend>' + label + '</legend>' +
    offerControl('date', 'Fecha de ' + label.toLowerCase(), key + 'Date', date || fallbackDate, undated) +
    offerControl('time', 'Hora de ' + label.toLowerCase(), key + 'Time', time, undated) +
    '<label class="offer-no-date"><input type="checkbox" data-offer-undated name="' + key + 'Undated"' +
    (undated ? ' checked' : '') + '> ' + (key === 'starts' ? 'Sin fecha (de inmediato)' : 'Sin fecha de cierre') + '</label></fieldset>';
}

function syncOfferSchedule(schedule) {
  const undated = schedule.querySelector('[data-offer-undated]').checked;
  const date = schedule.querySelector('input[type="date"]');
  const time = schedule.querySelector('input[type="time"]');
  const [year, month, day] = date.value.split('-').map(Number);
  const [hour, minute] = time.value.split(':');
  const short = month ? offerShortMonth.format(new Date(Date.UTC(2024, month - 1, 1))).replace('.', '') : '';
  date.parentElement.querySelector('[data-offer-value]').textContent = undated ? 'Sin fecha' : date.value
    ? day + ' de ' + short[0].toUpperCase() + short.slice(1) + ', ' + year : 'Elige una fecha';
  time.parentElement.querySelector('[data-offer-value]').textContent = time.value
    ? String(Number(hour) % 12 || 12).padStart(2, '0') + ':' + minute + (Number(hour) < 12 ? ' AM' : ' PM') : 'Elige una hora';
  for (const control of [date, time]) {
    control.disabled = undated;
    control.required = !undated;
    const picker = control.parentElement;
    if (undated) picker.open = false;
    picker.querySelector('summary').setAttribute('aria-disabled', String(undated));
  }
}

function offerDateValue(values, key) {
  if (values.has(key + 'Undated')) return '';
  const date = values.get(key + 'Date');
  const time = values.get(key + 'Time');
  if (!date || !time) throw new Error('Completa la fecha y la hora de ' + (key === 'starts' ? 'inicio.' : 'cierre.'));
  return date + 'T' + time;
}

function offerInputs(item) {
  return '<fieldset class="offer-fields"><legend>Publicación</legend>' +
    '<p class="field-help">Hora de Colombia. Abre la fecha o la hora para editarlas.</p>' +
    '<div class="offer-dates">' +
    offerDateFields('Inicio', 'starts', item?.startsAt, '08', !item) +
    offerDateFields('Cierre', 'ends', item?.endsAt, '19', !item) +
    '</div>' +
    '<label class="field">Dónde se muestra<select name="placement"><option value="list">Listado de promociones</option>' +
    '<option value="popup"' + (item?.placement === 'popup' ? ' selected' : '') + '>Ventana emergente</option></select></label>' +
    recordImageInput(item, 'Subir imagen', 'Vista previa del afiche') + '</fieldset>' +
    '<section class="offer-placement-preview"><h3>Vista previa</h3><p class="field-help" data-placement-label></p>' +
    '<div class="offer-placement-card"><span class="offer-placement-close" aria-hidden="true">×</span><div class="offer-placement-art" hidden></div><div class="offer-placement-copy">' +
    '<img class="offer-placement-logo" alt="Carnecol" hidden><strong data-preview-name></strong><p data-preview-detail></p>' +
    '<p data-preview-discount></p></div></div></section>';
}

function recordImageInput(item, label, alt, image = item?.image) {
  return '<label class="field">' + label + '<input type="file" name="offerImage" accept="image/jpeg,image/png,image/webp"></label>' +
    '<p class="field-help">JPG, PNG o WebP de hasta 8 MB.</p>' +
    '<img class="offer-preview" style="max-width:100%;max-height:240px;object-fit:contain" alt="' + alt + '"' +
    (image ? ' src="' + esc(image) + '"' : ' hidden') + '>' +
    '<label class="record-status"' + (item?.image ? '' : ' hidden') + '><input type="checkbox" name="removeOfferImage"> Quitar imagen guardada</label>';
}

function updateOfferPreview(form) {
  const preview = form?.querySelector('.offer-placement-preview');
  if (!preview) return;
  const fields = form.elements;
  const popup = fields.placement.value === 'popup';
  preview.dataset.placement = popup ? 'popup' : 'list';
  preview.querySelector('[data-placement-label]').textContent = popup ? 'Ventana emergente' : 'Listado de promociones';
  preview.querySelector('[data-preview-name]').textContent = fields.namedItem('name').value.trim() || 'Nombre de la promoción';
  preview.querySelector('[data-preview-detail]').textContent = fields.detail.value.trim();
  const discountField = fields.namedItem('value');
  discountField.required = !popup;
  const discount = discountField.valueAsNumber;
  preview.querySelector('[data-preview-discount]').textContent = !popup && discount > 0 && discount <= 100 ? discount + ' % de descuento' : '';
  const art = preview.querySelector('.offer-placement-art');
  art.hidden = art.querySelector('img').hidden || Boolean(fields.removeOfferImage?.checked && !fields.offerImage.files.length);
  const logo = preview.querySelector('.offer-placement-logo');
  const showLogo = popup && art.hidden && esSitioCarnecol(current()?.siteUrl);
  if (showLogo && !logo.hasAttribute('src')) logo.src = tiendaCarnecolRevision + '/img/logo-carnecol.png';
  logo.hidden = !showLogo;
}

editor.addEventListener('input', event => updateOfferPreview(event.target.form));

async function encodeOfferImage(file, limit) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Selecciona una imagen JPG, PNG o WebP de hasta 8 MB.');
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('No se pudo leer la imagen.'); });
  const canvas = document.createElement('canvas');
  try {
    for (const size of [1100, 850, 640, 480, 360]) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const image = canvas.toDataURL('image/webp', .82);
      if (image.startsWith('data:image/webp;') && image.length <= limit) return image;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('No se pudo optimizar la imagen. Prueba con un archivo más pequeño.');
}

editor.addEventListener('click', event => {
  if (event.target.closest('.offer-picker-summary[aria-disabled="true"]')) event.preventDefault();
});

editor.addEventListener('change', async event => {
  const field = event.target;
  const schedule = field.closest('[data-offer-schedule]');
  if (schedule) {
    syncOfferSchedule(schedule);
    return;
  }
  if (field.name !== 'offerImage' || !field.files[0]) return;
  const file = field.files[0];
  const form = field.form;
  const preview = form.querySelector('.offer-preview');
  const button = form.querySelector('button[type="submit"]');
  field.setCustomValidity('');
  if (button) button.disabled = true;
  try {
    const image = await encodeOfferImage(file, editor.dataset.section === 'catalog' ? productImageLimit : offerImageLimit);
    if (!form.isConnected || field.files[0] !== file) return;
    preview.src = image;
    preview.hidden = false;
    updateOfferPreview(form);
  } catch (error) {
    if (!form.isConnected || field.files[0] !== file) return;
    field.setCustomValidity(error.message);
    field.reportValidity();
  } finally {
    if (field.files[0] === file && button) button.disabled = false;
  }
});

function showEditor(id, key = section) {
  editor.dataset.mode = 'record';
  const business = current();
  const item = business[key].find(entry => entry.id === id);
  const fields = {
    catalog: ['Categoría', 'Precio en COP', 'type="number" min="0" max="1000000000" step="1" required'],
    offers: ['Descripción', 'Descuento (%)', 'type="number" min="0" max="100" step="0.01" required'],
    branches: ['Dirección', 'Horario', 'maxlength="160"'],
  }[key];
  const isProduct = key === 'catalog';
  editor.innerHTML = '<form id="entry-form"' + (isProduct ? ' class="product-editor"' : '') + '><div class="dialog-header"><h2>' +
    (isProduct ? (item ? 'Editar producto' : 'Nuevo producto') : (item ? 'Editar registro' : 'Nuevo registro')) + '</h2><button type="button" class="subtle" data-close aria-label="Cerrar">✕</button></div>' +
    (isProduct ? '<div class="product-editor-body"><div class="product-editor-fields">' : '') +
    input('Nombre', 'name', item?.name, 'required maxlength="100"' + (isProduct ? '' : ' autofocus')) +
    input(fields[0], 'detail', item?.detail, 'maxlength="160"') + input(fields[1], 'value', item?.value, fields[2]) +
    (key === 'catalog' ? visibleFields(business).map(([label, field]) => input(label, field, item?.[field], 'maxlength="160"')).join('') : '') +
    (key === 'offers' ? offerInputs(item) : '') +
    (isProduct ? '</div><section class="product-editor-photo" aria-label="Foto del producto">' +
      recordImageInput(item, productImage(business, item) ? 'Reemplazar foto' : 'Subir foto', 'Vista previa del producto', productImage(business, item)) +
      '</section></div>' : '') +
    (key === 'branches' ? input('WhatsApp de la sede', 'extra', whatsappLocal(item?.extra || (esSitioCarnecol(business.siteUrl) ? telefonosCarnecol[item?.name] : '')), 'type="tel" inputmode="tel" maxlength="30" placeholder="300 123 4567"') +
      '<p class="field-help">Escribe los 10 dígitos del celular. Si dejas el campo vacío, la tienda de revisión conserva su número original.</p>' : '') +
    (isProduct ? '' : '<label class="record-status"><input type="checkbox" name="active"' + (item?.active !== false ? ' checked' : '') + '> Activo</label>') +
    '<div id="dialog-notice" role="status"></div>' +
    '<div class="dialog-actions">' + (item ? '<button type="button" class="danger" data-delete>Eliminar</button>' : '') +
    '<button type="submit" class="primary">' + (isProduct ? 'Guardar producto' : 'Guardar registro') + '</button></div></form>';
  editor.querySelectorAll('[data-offer-schedule]').forEach(syncOfferSchedule);
  if (key === 'offers') {
    const form = editor.querySelector('#entry-form');
    form.querySelector('.offer-placement-art').append(form.querySelector('.offer-preview'));
    updateOfferPreview(form);
  }
  editor.dataset.id = id;
  editor.dataset.businessId = business.id;
  editor.dataset.section = key;
  editor.dataset.version = business.version ?? '';
  editor.showModal();
}

async function saveForm(form, action) {
  if (saving) return;
  const buttons = [...form.querySelectorAll('button:not(:disabled)')];
  saving = true;
  form.dataset.saving = 'true';
  form.setAttribute('aria-busy', 'true');
  for (const button of buttons) button.disabled = true;
  try { await action(new FormData(form)); }
  catch (error) { reportError(error); }
  finally {
    saving = false;
    delete form.dataset.saving;
    form.removeAttribute('aria-busy');
    for (const button of buttons) button.disabled = false;
  }
}

function reportError(error) {
  if (error.status === 401 && role && !store.role) {
    if (editor.open) editor.close();
    render();
  }
  if (error.status === 403 && error.message === inactiveSubscription) {
    if (editor.open) editor.close();
    render();
  }
  notice(error.message, error.status === 401 || error.status === 409);
}

async function updateCollection(form, deleting = false) {
  await saveForm(form, async values => {
    const business = current();
    const key = editor.dataset.section;
    if (!business || business.id !== editor.dataset.businessId) throw new Error('Vuelve a seleccionar el negocio antes de guardar.');
    const id = editor.dataset.id;
    const name = String(values.get('name')).trim();
    if (!deleting && !name) throw new Error('Escribe el nombre del registro.');
    const previous = business[key].find(entry => entry.id === id);
    const item = {
      id: id || crypto.randomUUID(), name, detail: String(values.get('detail')).trim(),
      value: key === 'branches' ? String(values.get('value')).trim() : Number(values.get('value')),
      active: key === 'catalog' ? (previous?.active ?? true) : values.has('active'),
      ...Object.fromEntries(recordFields.map(field => [field, String(values.get(field) ?? previous?.[field] ?? '').trim()])),
    };
    if (key === 'branches' && !deleting) {
      const number = normalizeBranchWhatsapp(item.extra);
      if (number === null) throw new Error('Escribe un celular colombiano de 10 dígitos.');
      item.extra = number;
    }
    if (key === 'offers' && !deleting) {
      const startsAt = offerDateValue(values, 'starts');
      const endsAt = offerDateValue(values, 'ends');
      if (startsAt && endsAt && endsAt <= startsAt) throw new Error('La fecha de cierre debe ser posterior a la de inicio.');
      Object.assign(item, { startsAt, endsAt, placement: String(values.get('placement') ?? 'list') });
    }
    if ((key === 'offers' || key === 'catalog') && !deleting) {
      const file = values.get('offerImage');
      const limit = key === 'catalog' ? productImageLimit : offerImageLimit;
      const image = file?.size ? await encodeOfferImage(file, limit) : values.has('removeOfferImage') ? '' : previous?.image ?? '';
      const others = ['catalog', 'offers'].reduce((total, module) => total + business[module]
        .filter(record => module !== key || record.id !== id)
        .reduce((sum, record) => sum + (record.image?.length ?? 0), 0), 0);
      if (others + image.length > offerImagesBudget) throw new Error('El espacio de imágenes está lleno. Quita una imagen anterior para guardar.');
      item.image = image;
    }
    const records = deleting ? business[key].filter(entry => entry.id !== id) :
      id ? business[key].map(entry => entry.id === id ? item : entry) : [...business[key], item];
    if (records.length > 500) throw new Error('Este módulo admite hasta 500 registros.');
    const persisted = await store.saveBusiness({ ...business, [key]: records }, key, Number(editor.dataset.version));
    editor.close();
    render();
    notice(persisted ? (deleting ? 'Registro eliminado.' : 'Registro guardado.') : 'Cambio aplicado durante esta visita.');
  });
}

const sectionFromHash = hash => {
  const key = hash.slice(1);
  if (key === 'inicio') return 'home';
  return ['home', ...moduleKeys, 'settings', 'website'].includes(key) ? key : null;
};

function openSection(key) {
  if (capabilities.emailAuth) {
    if (key !== section || history.state?.oficioSection !== key) {
      history.pushState({ oficioSection: key }, '', location.pathname + location.search);
    }
  } else {
    location.hash = key === 'home' ? 'inicio' : key;
  }
  navigate();
}

function navigate() {
  const linkedSection = sectionFromHash(location.hash);
  if (capabilities.emailAuth && linkedSection) {
    history.replaceState({ oficioSection: linkedSection }, '', location.pathname + location.search);
  }
  section = linkedSection ?? (capabilities.emailAuth ? history.state?.oficioSection : null) ?? 'home';
  query = '';
  filter = 'all';
  render();
}

$('#business').addEventListener('change', event => {
  store.selectBusiness(event.target.value);
  openSection('home');
});

main.addEventListener('input', event => {
  const settingsForm = event.target.closest('#settings-form');
  if (settingsForm) {
    updateSettingsPreview(settingsForm);
    return;
  }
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

main.addEventListener('change', event => {
  if (event.target.matches('#team-invite :is([name="givenName"], [name="familyName"])')) {
    event.target.value = formatPersonName(event.target.value);
  }
  if (event.target.matches('#settings-form input[name="siteUrl"]') && esSitioCarnecol(event.target.value.trim())) {
    void importarIdentidadCarnecol(event.target.form);
  }
  if (event.target.matches('#settings-form input[name="logo"]')) updateSettingsPreview($('#settings-form'), true);
});

main.addEventListener('load', event => {
  const logo = event.target;
  if (!logo.matches?.('[data-business-logo]')) return;
  logo.hidden = false;
  if (logo.nextElementSibling?.matches('.hero-logo-fallback')) logo.nextElementSibling.hidden = true;
}, true);

main.addEventListener('error', event => {
  if (event.target.matches?.('.preview-brand [data-business-logo]')) {
    $('#logo-help').textContent = 'No se pudo cargar el logo. Revisa que el enlace abra directamente una imagen.';
  }
}, true);

async function toggleRecordStatus(button) {
  const business = current();
  const key = button.dataset.statusModule;
  if (saving || !moduleKeys.includes(key) || !business?.modules[key] || !access(role, key) || subscriptionReadOnly()) return;
  const id = button.dataset.recordStatus;
  const record = business[key].find(item => item.id === id);
  if (!record) return;

  saving = true;
  button.disabled = true;
  try {
    const entries = business[key].map(item => item.id === id ? { ...item, active: !item.active } : item);
    await store.saveBusiness({ ...business, [key]: entries }, key, business.version);
    render();
    const updated = [...main.querySelectorAll('[data-record-status]')].find(control =>
      control.dataset.recordStatus === id && control.dataset.statusModule === key);
    (updated ?? $('#filter') ?? main.querySelector('a[href="#' + key + '"]'))?.focus();
    notice((record.active ? 'Se desactivó ' : 'Se activó ') + record.name + '.');
  } catch (error) {
    reportError(error);
  } finally {
    button.disabled = false;
    saving = false;
  }
}

main.addEventListener('click', async event => {
  const passwordButton = event.target.closest('[data-toggle-password]');
  if (passwordButton) {
    const password = passwordButton.form.elements.namedItem('password');
    const show = password.type === 'password';
    password.type = show ? 'text' : 'password';
    passwordButton.setAttribute('aria-pressed', String(show));
    passwordButton.title = show ? 'Ocultar contraseña' : 'Mostrar contraseña';
    return;
  }
  if (event.target.closest('#cancel-initial-password')) {
    try { await store.logout(); render(); } catch (error) { reportError(error); }
    return;
  }
  const statusButton = event.target.closest('[data-record-status]');
  if (statusButton) {
    await toggleRecordStatus(statusButton);
    return;
  }
  const importarSedes = event.target.closest('#import-carnecol-branches');
  if (importarSedes) {
    await importarSedesCarnecol(importarSedes);
    return;
  }
  if (event.target.closest('#import-carnecol-identity')) {
    await importarIdentidadCarnecol($('#settings-form'));
    return;
  }
  if (event.target.closest('#download-qr')) { downloadQr(); return; }
  if (event.target.closest('#open-csv') && !saving && access(role, 'catalog') && !subscriptionReadOnly()) { openCsv(); return; }
  if (event.target.closest('#copy-business-summary')) {
    await copyBusinessSummary();
    return;
  }
  const color = event.target.closest('[data-brand-color]');
  if (color) {
    const form = color.form;
    form.elements.color.value = color.dataset.brandColor;
    updateSettingsPreview(form);
    return;
  }
  if (event.target.closest('[data-create-business]') && store.canCreateBusiness && !current()) {
    openBusinessForm();
    return;
  }
  const copyButton = event.target.closest('[data-copy-website]');
  if (copyButton && canManageWebsite(current())) {
    try {
      await navigator.clipboard.writeText(document.getElementById(copyButton.dataset.copyWebsite).textContent);
      notice('Copiado al portapapeles.');
    } catch { notice('Selecciona el texto y cópialo manualmente.'); }
    return;
  }
  const authButton = event.target.closest('[data-auth]');
  if (authButton && capabilities.emailAuth && !saving) {
    authMode = authButton.dataset.auth;
    emailToken = null;
    render();
    return;
  }
  if (event.target.closest('#download-website') && canManageWebsite(current())) {
    const business = current();
    downloadJson(publicWebsite(business, { ...websiteDefaults, ...business.website }), 'catalogo-publico');
    return;
  }
  const button = event.target.closest('[data-edit]');
  const key = button?.dataset.editModule ?? section;
  if (button && moduleKeys.includes(key) && access(role, key) && !subscriptionReadOnly()) showEditor(button.dataset.edit, key);
});

main.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  if (form.matches('#team-invite, .team-member')) {
    const business = current();
    const container = $('#team-members');
    const status = $('#team-status');
    const action = form.id === 'team-invite' ? 'create' : event.submitter?.value === 'remove' ? 'remove' : 'role';
    if (action === 'remove' && !window.confirm('¿Retirar este acceso al negocio?')) return;
    void saveForm(form, async values => {
      const data = { action, email: values.get('email'), role: values.get('role') };
      if (action === 'create') {
        data.givenName = formatPersonName(values.get('givenName'));
        data.familyName = formatPersonName(values.get('familyName'));
        if (!data.givenName || !data.familyName) throw new Error('Escribe los nombres y apellidos.');
      }
      const result = await store.updateTeam(business.id, data);
      if (!container.isConnected) return;
      if (form.id === 'team-invite') form.reset();
      showTeamMembers(container, result.members);
      status.textContent = action === 'remove' ? 'Acceso retirado.' : action === 'create' ? 'Usuario creado.' : 'Rol actualizado.';
      if (result.temporaryPassword) showTemporaryPassword(values.get('email'), result.temporaryPassword);
    });
    return;
  }
  saveForm(form, async values => {
    if (form.id === 'initial-password') {
      if (values.get('password') !== values.get('confirmation')) throw new Error('Las contraseñas nuevas no coinciden.');
      let result;
      try { result = await store.authenticate('initial-password', { password: values.get('password'), previousPassword: values.get('previousPassword') }); }
      catch (error) { if (error.status === 401) { await store.load(); render(); } throw error; }
      authMode = 'login';
      render();
      notice(result.message);
      return;
    }
    if (form.id === 'login') {
      const credentials = Object.fromEntries(values);
      const operation = capabilities.emailAuth ? authMode : 'login';
      const result = await store.authenticate(operation, credentials, { token: emailToken, pkce: !!recoveryCode && operation === 'reset' });
      if (operation !== 'login') {
        authMode = 'login';
        emailToken = null;
        render();
        notice(result.message);
        return;
      }
      navigate();
      return;
    }
    const business = current();
    if (form.id === 'website-form') {
      const website = websiteForm(values);
      if (!validateWebsite(website)) throw new Error('Revisa los datos de la página.');
      const persisted = await store.saveBusiness({ ...business, website: { ...website, publish: values.has('publish') } }, 'website');
      render();
      notice(persisted ? 'Cambios del sitio guardados.' : 'Cambio aplicado durante esta visita.');
      return;
    }
    const config = Object.fromEntries(businessSettings
      .map(key => [key, String(values.get(key)).trim()]));
    if (!config.name || !config.catalogLabel) throw new Error('Completa el nombre del negocio y del catálogo.');
    config.modules = Object.fromEntries(moduleKeys.map(key => [key, values.has(key)]));
    const persisted = await store.saveBusiness({ ...business, ...config }, 'settings');
    render();
    notice(persisted ? 'Configuración guardada.' : 'Cambio aplicado durante esta visita.');
  });
});

editor.addEventListener('submit', event => {
  event.preventDefault();
  if (editor.dataset.mode === 'business') createBusiness(event.target);
  else if (editor.dataset.mode === 'csv') confirmCsv(event.target);
  else updateCollection(event.target);
});
editor.addEventListener('input', event => {
  if (editor.dataset.mode === 'csv' && event.target.id === 'csv-text') { resetCsvPreview(); return; }
  if (editor.dataset.mode !== 'business') return;
  const invalid = editor.querySelector('[aria-invalid="true"]');
  if (invalid?.name !== event.target.name) return;
  invalid.removeAttribute('aria-invalid');
  $('#dialog-notice').textContent = '';
});
editor.addEventListener('change', async event => {
  if (editor.dataset.mode !== 'csv' || event.target.id !== 'csv-file') return;
  resetCsvPreview();
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > maxCsvLength) { notice('El archivo CSV debe tener menos de 512 KB.', true); return; }
  try {
    const source = await file.text();
    if (editor.open && event.target.isConnected && event.target.files[0] === file) $('#csv-text').value = source;
  } catch { if (editor.open && event.target.isConnected) notice('No se pudo leer el archivo CSV.', true); }
});
editor.addEventListener('close', () => editor.classList.remove('wide-dialog'));
editor.addEventListener('cancel', event => {
  if (editor.querySelector('form')?.dataset.saving) event.preventDefault();
});
editor.addEventListener('click', event => {
  if (event.target.closest('#review-csv')) previewCsv();
  if (event.target.closest('[data-close]')) editor.close();
  if (event.target.closest('[data-delete]') && confirm('¿Eliminar este registro?')) updateCollection($('#entry-form'), true);
});
$('#logout').addEventListener('click', async () => {
  if (saving) return;
  const button = $('#logout');
  saving = true;
  button.disabled = true;
  try {
    await store.logout();
    render();
  } catch (error) { reportError(error); }
  finally {
    saving = false;
    button.disabled = false;
  }
});

if (capabilities.emailAuth) {
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('a[href^="#"]');
    const key = sectionFromHash(link?.getAttribute('href') ?? '');
    if (!key) return;
    event.preventDefault();
    openSection(key);
  });
  addEventListener('popstate', navigate);
}
addEventListener('hashchange', navigate);
try { await store.load({ recoveryPending: !!emailToken || expiredRecovery }); }
catch (error) { reportError(error); }
navigate();
$('.shell').style.removeProperty('visibility');
