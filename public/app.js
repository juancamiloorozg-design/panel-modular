import { moduleKeys, moduleLabels, access, businessSettings, businessDraftIssues, catalogFields, recordFields, validLogo, websiteDefaults, publicWebsite, validateWebsite, templateOptions } from './model.js?v=mobile-1';
import { createStore, inactiveSubscription } from './store.js?v=mobile-1';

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
let query = '';
let filter = 'all';
let section = 'home';
const main = $('#main');
const editor = $('#editor');
const current = store.current;
const subscriptionReadOnly = () => Boolean(store.subscription && store.subscription.state !== 'active');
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

function setupGuide(business, labels, keys, active) {
  const canConfigure = access(role, 'settings');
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
    '<div class="hero-identity">' +
    (business.logo ? '<img class="hero-logo" data-business-logo hidden src="' + esc(business.logo) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '<span class="hero-logo hero-logo-fallback" aria-hidden="true">' + esc(initials(business.name)) + '</span>' +
    '<div>' + (business.industry ? '<p class="hero-industry">' + esc(business.industry) + '</p>' : '') +
    '<h1>' + esc(business.name) + '</h1></div></div><p class="hero-description">' + esc(business.summaryText || defaultSummary) + '</p>' +
    '<div class="hero-actions">' + (business.modules.catalog ? '<a class="hero-link" href="#catalog">Ver ' + esc(labels.catalog) + ' <span aria-hidden="true">↗</span></a>' :
      access(role, 'settings') ? '<a class="hero-link" href="#settings">Configurar negocio <span aria-hidden="true">↗</span></a>' : '') +
    '<button type="button" class="hero-link hero-link-secondary" id="copy-business-summary">Copiar resumen para WhatsApp</button></div>' +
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
  const branches = business.modules.branches ? '<section class="card branches-card"><div class="card-header"><div><h2>' + esc(labels.branches) + '</h2><p>Ubicaciones del negocio</p></div>' +
    '<a class="text-action" href="#branches">Ver todas <span aria-hidden="true">→</span></a></div>' +
    (business.branches.length ? '<ul class="branch-list">' + business.branches.slice(0, 4).map(item =>
      '<li><span class="branch-icon" aria-hidden="true">⌖</span><div><strong>' + esc(item.name) +
      '</strong><small>' + esc(item.detail || 'Dirección pendiente') + '</small></div>' + status(item) + '</li>'
    ).join('') + '</ul>' : '<p class="empty">Todavía no hay sedes registradas.</p>') + '</section>' : '';
  return hero + setupGuide(business, labels, keys, active) + metrics + '<div class="overview-grid' + (catalog && branches ? ' with-sides' : '') + '">' + catalog + branches + '</div>' +
    (keys.length === 0 ? '<section class="card collection-empty first-module"><h2>Elige qué quieres gestionar</h2>' + (access(role, 'settings') ?
      '<p>Activa los módulos que necesite tu negocio. Puedes cambiar el nombre del catálogo y agregar campos propios.</p>' +
      '<a class="primary" href="#settings">Elegir módulos</a>' : '<p>Este negocio aún no tiene módulos activos.</p>') + '</section>' : '');
}

function collection(business, key, label) {
  const editable = access(role, key) && !subscriptionReadOnly();
  if (!business[key].length) {
    return pageTitle(label, 'Gestiona los registros de ' + business.name + '.') +
      '<section class="card collection-empty"><h2>' + (key === 'catalog' ? 'Tu catálogo está vacío' : 'Todavía no hay ' + label.toLocaleLowerCase('es')) + '</h2>' +
      (editable ? '<p>Los registros activos podrán mostrarse en el catálogo web cuando habilites este módulo en la publicación.</p>' + newRecordButton(key) : '') + '</section>';
  }
  const entries = business[key].filter(item => {
    const matched = [item.name, item.detail, ...(key === 'catalog' ? visibleFields(business).map(([, field]) => item[field]) : [])].join(' ').toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es'));
    return matched && (filter === 'all' || item.active === (filter === 'active'));
  });
  return pageTitle(label, 'Consulta y organiza los registros de ' + business.name + '.',
    editable ? newRecordButton(key) : '') +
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

const brandColors = [['#1c5746', 'Verde'], ['#32516e', 'Azul'], ['#59428d', 'Violeta'], ['#942c43', 'Granate'], ['#84522d', 'Cobre'], ['#343b46', 'Grafito']];

function settings(business) {
  const labels = moduleLabels(business);
  return pageTitle('Configuración', 'Personaliza el panel de tu negocio.') +
    '<form id="settings-form" class="customization"><div><section class="card settings-card"><h2>Identidad y contacto</h2><div class="fields">' +
      input('Nombre del negocio', 'name', business.name, 'required maxlength="90"') +
      input('Tipo de negocio', 'industry', business.industry, 'maxlength="90"') +
      input('Correo', 'email', business.email, 'type="email" maxlength="90"') +
      input('WhatsApp o teléfono', 'phone', business.phone, 'type="tel" maxlength="90"') +
      input('Sitio web del negocio', 'siteUrl', business.siteUrl, 'type="url" maxlength="500" placeholder="https://tu-negocio.com" pattern="https://.+"') +
      input('URL HTTPS del logo', 'logo', business.logo, 'type="url" maxlength="500" pattern="https://.+"') +
      input('Descripción en el resumen', 'summaryText', business.summaryText, 'maxlength="160" placeholder="Una frase sobre tu negocio"') +
    '</div><p class="field-help" id="logo-help" role="status">Usa el enlace directo a una imagen PNG, JPG o WebP para el logo.</p>' +
    '<div class="brand-colors"><div role="group" aria-label="Colores de marca">' + brandColors.map(([hex, name]) =>
      '<button type="button" class="color-swatch" data-brand-color="' + hex + '" aria-label="' + name + '" title="' + name + '" style="--swatch:' + hex + '"></button>').join('') +
    '</div>' + input('Color personalizado', 'color', business.color, 'type="color"') + '</div></section>' +
    '<section class="card settings-card"><h2>Módulos del menú</h2><div class="module-settings">' + [
      ['catalog', 'catalogLabel', 'Catálogo', 'Nombre del catálogo', 'required maxlength="90"'],
      ['offers', 'offersLabel', 'Promociones', 'Nombre de promociones', 'maxlength="90"'],
      ['branches', 'branchesLabel', 'Sedes', 'Nombre de sedes', 'maxlength="90"'],
    ].map(([key, name, label, caption, attrs]) => '<div class="module-setting"><label class="module-toggle"><input type="checkbox" name="' + key + '"' +
      (business.modules[key] ? ' checked' : '') + '> ' + label + '</label>' + input(caption + ' en el menú', name, labels[key], attrs) + '</div>').join('') +
    '</div></section><section class="card settings-card"><h2>Campos del catálogo</h2><p class="field-help">Agrega detalles como duración, material o unidad de venta.</p><div class="fields">' +
      catalogFields.map((key, index) => input('Campo personalizado ' + (index + 1), key, business[key], 'maxlength="90"')).join('') +
    '</div></section><button class="primary">Guardar cambios</button></div>' +
    '<section class="card settings-card customization-preview"><h2>Vista previa del panel</h2><div class="preview-brand"><div class="hero-identity">' +
    '<img data-business-logo hidden alt="" referrerpolicy="no-referrer"><span class="hero-logo-fallback" aria-hidden="true"></span>' +
    '<div><small id="preview-industry" class="hero-industry"></small><strong id="preview-business-name"></strong></div></div>' +
    '<p id="preview-description" class="hero-description"></p></div>' +
    '<ul class="preview-menu" id="preview-menu" aria-label="Menú de ejemplo"></ul></section></form>';
}

function updateSettingsPreview(form, refreshLogo = false) {
  const values = Object.fromEntries(new FormData(form));
  const preview = form.querySelector('.customization-preview');
  preview.style.setProperty('--accent', values.color);
  const name = values.name.trim() || 'Tu negocio';
  $('#preview-business-name').textContent = name;
  $('#preview-industry').textContent = values.industry.trim();
  $('#preview-description').textContent = values.summaryText.trim() || defaultSummary;
  preview.querySelector('.hero-logo-fallback').textContent = initials(name);
  for (const swatch of form.querySelectorAll('[data-brand-color]')) {
    swatch.setAttribute('aria-pressed', String(swatch.dataset.brandColor === values.color));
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
  function cards(title, rows, details) {
    if (!rows) return '';
    return '<section class="web-section"><h3>' + esc(title) + '</h3><div class="web-items">' +
      (rows.length ? rows.map(row => '<article><strong>' + esc(row.name) + '</strong>' +
        details(row).filter(Boolean).map(value => '<span>' + esc(value) + '</span>').join('') +
        '</article>').join('') : '<p>Sin registros activos.</p>') + '</div></section>';
  }
  return '<div class="web-sample ' + (site.layout === 'list' ? 'web-list' : 'web-cards') + '">' +
    '<div class="web-sample-title">' + (site.logo ? '<img data-business-logo hidden src="' + esc(site.logo) + '" alt="" referrerpolicy="no-referrer">' : '') +
    '<div><h2>' + esc(site.headline) + '</h2>' + (site.intro ? '<p>' + esc(site.intro) + '</p>' : '') + '</div></div>' +
    (site.catalog ? cards(site.catalog.title, site.catalog.items, item =>
      [item.category, money.format(item.price), ...item.fields.map(field => field.label + ': ' + field.value)]) : '') +
    cards(site.labels.offers, site.offers, item => [item.description, item.discount + ' % de descuento']) +
    cards(site.labels.branches, site.branches, item => [item.address, item.hours]) + '</div>';
}

function websiteSettings(business) {
  const settings = { ...websiteDefaults, ...business.website };
  const labels = moduleLabels(business);
  const publication = settings.key ? location.origin + '/api/public/website/' + encodeURIComponent(settings.key) : '';
  const embed = publication && capabilities.embed ? '<script src="' + location.origin + '/embed.js" data-catalogo="' + settings.key + '"></script>' : '';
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

function render() {
  ({ role } = store);
  const subscription = role ? store.subscription : null;
  const readOnly = subscriptionReadOnly();
  const badge = $('#subscription-badge');
  const planLabel = { demo: 'Demo', basic: 'Basic', pro: 'Pro' };
  const stateLabel = { active: 'Activa', suspended: 'Suspendida', expired: 'Vencida' };
  badge.hidden = !subscription;
  if (subscription) {
    badge.textContent = 'Plan ' + planLabel[subscription.plan] + ' · ' + stateLabel[subscription.state];
    badge.classList.toggle('active', !readOnly);
    badge.classList.toggle('inactive', readOnly);
  }
  $('#subscription-notice').hidden = !readOnly;
  if (!role && capabilities.emailAuth) {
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
  const { businesses } = store;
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
    $('#avatar').textContent = 'O';
    main.innerHTML = pageTitle('Configura tu negocio', 'Crea tu espacio para guardar tus datos y conectar tu catálogo.') +
      '<section class="card collection-empty"><h2>Crea tu negocio</h2><p>Empieza desde cero o elige una plantilla que puedas adaptar a tu actividad.</p>' +
      '<button class="primary" type="button" data-create-business>Crear negocio</button></section>';
    return;
  }
  const labels = { home: 'Resumen', ...moduleLabels(business), settings: 'Configuración', website: 'Conectar sitio web' };
  const allowed = ['home', ...moduleKeys.filter(key => business.modules[key]), ...(access(role, 'settings') ? ['settings', 'website'] : [])];
  if (!allowed.includes(section)) section = 'home';
  document.documentElement.style.setProperty('--accent', business.color);
  $('#business').innerHTML = multipleBusinesses ? businesses.map(item =>
    '<option value="' + esc(item.id) + '"' + (business.id === item.id ? ' selected' : '') + '>' + esc(item.name) + '</option>').join('') : '';
  $('#nav').innerHTML = allowed.map(key => {
    const hash = key === 'home' ? 'inicio' : key;
    return '<a href="#' + hash + '"' + (key === section ? ' aria-current="page"' : '') + '><span aria-hidden="true">' +
      symbols[key] + '</span><span class="nav-label">' + esc(labels[key]) + '</span></a>';
  }).join('');
  $('#breadcrumb-business').textContent = business.name;
  $('#breadcrumb-section').textContent = labels[section];
  $('#avatar').textContent = initials(business.name);
  $('#mode').textContent = store.modeLabel;
  $('#logout').hidden = !capabilities.logout;
  $('#create-business').hidden = !store.canCreateBusiness;
  $('#download-business').hidden = role !== 'admin';
  main.innerHTML = section === 'home' ? summary(business, labels) : section === 'settings' ? settings(business) :
    section === 'website' ? websiteSettings(business) : collection(business, section, labels[section]);
  if (section === 'settings') updateSettingsPreview($('#settings-form'), true);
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
    location.hash = 'inicio';
    navigate();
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
      active: values.has('active'),
      ...Object.fromEntries(recordFields.map(field => [field, String(values.get(field) ?? previous?.[field] ?? '').trim()])),
    };
    const records = deleting ? business[key].filter(entry => entry.id !== id) :
      id ? business[key].map(entry => entry.id === id ? item : entry) : [...business[key], item];
    if (records.length > 500) throw new Error('Este módulo admite hasta 500 registros.');
    const persisted = await store.saveBusiness({ ...business, [key]: records }, key, Number(editor.dataset.version));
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
  store.selectBusiness(event.target.value);
  if (location.hash !== '#inicio') location.hash = 'inicio';
  else navigate();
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

main.addEventListener('click', async event => {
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
  if (copyButton && access(role, 'website')) {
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
  if (event.target.closest('#download-website') && role === 'admin') {
    const business = current();
    downloadJson(publicWebsite(business, { ...websiteDefaults, ...business.website }), 'catalogo-publico');
    return;
  }
  const button = event.target.closest('[data-edit]');
  if (button && access(role, section) && !subscriptionReadOnly()) showEditor(button.dataset.edit);
});

main.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  saveForm(form, async values => {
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
  else updateCollection(event.target);
});
editor.addEventListener('input', event => {
  if (editor.dataset.mode !== 'business') return;
  const invalid = editor.querySelector('[aria-invalid="true"]');
  if (invalid?.name !== event.target.name) return;
  invalid.removeAttribute('aria-invalid');
  $('#dialog-notice').textContent = '';
});
editor.addEventListener('cancel', event => {
  if (editor.querySelector('form')?.dataset.saving) event.preventDefault();
});
editor.addEventListener('click', event => {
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

addEventListener('hashchange', navigate);
try { await store.load({ recoveryPending: !!emailToken || expiredRecovery }); }
catch (error) { reportError(error); }
navigate();
