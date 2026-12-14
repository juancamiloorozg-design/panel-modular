import { moduleKeys, moduleLabels, access, brandPalettes, headerStyles, businessSettings, businessDraftIssues, catalogFields, recordFields, validLogo, websiteDefaults, publicWebsite, validateWebsite, templateOptions } from './model.js?v=site-scan-1';
import { createStore, inactiveSubscription } from './store.js?v=site-scan-1';
import { maxCsvLength, parseCatalogCsv } from './catalog-csv.js?v=admin-7';
import { drawQr } from './qr.js?v=admin-7';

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
const defaultSecondary = '#111827';
const validBrandColor = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
let createdIdentityDraft;
const scanDrafts = new WeakMap();

function brandContrast(color) {
  const channels = color.slice(1).match(/../g).map(pair => Number.parseInt(pair, 16) / 255)
    .map(channel => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2] > .179 ? '#000000' : '#FFFFFF';
}

function applyBrandTheme(settings) {
  const primary = validBrandColor(settings.color) ? settings.color : '#059669';
  const secondary = validBrandColor(settings.secondaryColor) ? settings.secondaryColor : defaultSecondary;
  const theme = document.documentElement.style;
  theme.setProperty('--brand-primary', primary);
  theme.setProperty('--brand-secondary', secondary);
  theme.setProperty('--brand-tint', 'color-mix(in srgb, ' + primary + ' 11%, white)');
  theme.setProperty('--brand-border', 'color-mix(in srgb, ' + primary + ' 38%, #94a3b8)');
  theme.setProperty('--brand-contrast', brandContrast(primary));
  document.documentElement.dataset.brand = 'active';
}

const headerStyleLabels = { classic: 'Clásica', brand: 'De marca', light: 'Clara' };
const headerStyleDetails = { classic: 'Fondo oscuro', brand: 'Degradado con tu color', light: 'Fondo blanco' };
const carnecolBrand = {
  industry: 'Carnicería y tienda de alimentos',
  color: '#e30613',
  logo: 'https://carnecol-revision.vercel.app/img/logo-carnecol.png',
  siteUrl: 'https://www.carnecolsas.com/',
  summaryText: 'Administra cortes, promociones y sedes de Carnecol.',
  secondaryColor: '#3b1019', headerStyle: 'brand', catalogLabel: 'Cortes', fieldLabel: 'Unidad de venta',
  fieldTwo: 'Presentación', fieldThree: 'Código de tienda',
};
const carnecolName = name => name.trim().toLowerCase() === 'carnecol';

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
  const activeRecords = Object.fromEntries(moduleKeys.map(key => [
    key, business.modules[key] ? business[key].filter(item => item.active) : [],
  ]));
  const active = Object.values(activeRecords).reduce((count, items) => count + items.length, 0);
  const subscription = store.subscription;
  const metrics = [
    ['catalog', 'Ítems activos', activeRecords.catalog.length, business.modules.catalog ? labels.catalog : 'Catálogo desactivado'],
    ['offers', 'Ofertas vigentes', activeRecords.offers.length, business.modules.offers ? labels.offers : 'Promociones desactivadas'],
    ['branches', 'Sedes activas', activeRecords.branches.length, business.modules.branches ? labels.branches : 'Sedes desactivadas'],
  ];
  if (subscription) {
    metrics.push(['subscription', 'Suscripción', subscriptionStates[subscription.state], 'Plan ' + planLabels[subscription.plan]]);
  }
  const metricCards = metrics.map(([key, label, value, detail]) => {
    const link = keys.includes(key);
    return '<' + (link ? 'a href="#' + key + '"' : 'article') + ' class="card metric">' +
      '<span class="metric-icon icon-' + key + '" aria-hidden="true">' + (symbols[key] || '◈') + '</span>' +
      '<span class="metric-label">' + esc(label) + '</span><strong>' + esc(value) + '</strong><small>' + esc(detail) + '</small>' +
      (link ? '</a>' : '</article>');
  }).join('');
  const hero = '<section class="hero" data-header-style="' + esc(business.headerStyle ?? 'classic') + '"><div class="hero-copy"><div class="hero-identity">' +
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
    (activeRecords.catalog.length ? rowTable(business, 'catalog', activeRecords.catalog.slice(0, 5), false) :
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

function collection(business, key, label) {
  const editable = access(role, key) && !subscriptionReadOnly();
  const actions = editable ? '<div class="section-actions">' +
    (key === 'catalog' ? '<button type="button" class="subtle" id="open-csv">Importar CSV</button>' : '') + newRecordButton(key) + '</div>' : '';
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

function websiteImportCard() {
  return '<section class="card settings-card settings-section website-import">' +
    '<header><h2>Importar desde sitio web</h2></header>' +
    '<div class="website-import-actions">' +
    input('URL del sitio a analizar', 'scanUrl', '', 'type="text" inputmode="url" maxlength="2048" placeholder="https://tu-negocio.com"') +
    '<button class="subtle" type="button" data-scan-website>Analizar página</button></div>' +
    '<p data-scan-status role="status"></p><div class="website-import-result" data-scan-result hidden>' +
    '<ul data-scan-diagnostics></ul><button class="subtle" type="button" data-scan-undo>Deshacer escaneo</button></div></section>';
}

function scanInputUrl(value) {
  const url = URL.parse(value.trim());
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Escribe una dirección web que empiece por https:// o http://.');
  }
  return url;
}

function demoIdentity(url) {
  const domain = url.hostname.replace(/^www\./i, '');
  if (domain === 'carnecolsas.com') {
    return { name: 'Carnecol', businessType: 'Comercio', description: carnecolBrand.summaryText,
      logoUrl: carnecolBrand.logo, brandColor: carnecolBrand.color, secondaryColor: carnecolBrand.secondaryColor,
      palette: [carnecolBrand.color, carnecolBrand.secondaryColor], coverStyle: 'brand',
      contact: { website: carnecolBrand.siteUrl }, modules: {
        catalog: { enabled: true, label: 'Cortes' }, promotions: { enabled: true, label: 'Promociones' },
        locations: { enabled: true, label: 'Sedes' },
      }, customFields: ['Unidad de venta', 'Presentación', 'Peso'],
      diagnostics: ['Identidad de ejemplo de Carnecol en modo demo.'] };
  }
  const label = domain.split('.')[0].replace(/[-_]+/g, ' ');
  const match = /barber|estudio|consult|taller/.test(label);
  const type = /taller/.test(label) ? 'Taller' : match ? 'Servicios' : /tienda|mercad|shop|cafe|panad/.test(label) ? 'Comercio' : '';
  return { name: label.charAt(0).toUpperCase() + label.slice(1), businessType: type,
    contact: { website: url.origin + url.pathname }, palette: [],
    ...(type ? { modules: { catalog: { enabled: true, label: match ? 'Servicios' : 'Productos' } },
      customFields: match ? ['Duración', 'Garantía', 'Referencia'] : ['Unidad de venta', 'Presentación'] } : {}),
    diagnostics: ['Sugerencia basada en el dominio. La demo no lee la página externa.'] };
}

function scanControls(form) {
  return [...form.elements].filter(control => ['input', 'select'].includes(control.localName) && control.name !== 'scanUrl');
}

function applyDetectedIdentity(form, detected) {
  const fields = {
    name: [detected.name, 90], industry: [detected.businessType, 90], summaryText: [detected.description, 160],
    email: [detected.contact?.email, 90], phone: [detected.contact?.phone, 90],
    siteUrl: [validLogo(detected.contact?.website) ? detected.contact.website : '', 500],
    logo: [settingsLogoUrl(detected.logoUrl ?? ''), 500],
    headerStyle: [validBrandColor(detected.brandColor) && headerStyles.includes(detected.coverStyle) ? detected.coverStyle : '', 12],
  };
  for (const [field, [value, length]] of Object.entries(fields)) {
    if (typeof value === 'string' && value.trim()) form.elements[field].value = value.trim().slice(0, length);
  }
  for (const [field, value] of [['color', detected.brandColor], ['secondaryColor', detected.palette?.length > 1 ? detected.secondaryColor : '']]) {
    if (!validBrandColor(value)) continue;
    form.elements[field].value = value;
    form.elements[field === 'color' ? 'colorHex' : 'secondaryHex'].value = value.toUpperCase();
  }
  const mappings = [['catalog', 'catalogLabel', 'catalog'], ['offers', 'offersLabel', 'promotions'], ['branches', 'branchesLabel', 'locations']];
  for (const [module, label, detectedKey] of mappings) {
    const suggestion = detected.modules?.[detectedKey];
    if (suggestion?.enabled) {
      form.elements[module].checked = true;
      if (suggestion.label) form.elements[label].value = String(suggestion.label).slice(0, 90);
    }
  }
  const suggestions = (detected.customFields ?? []).filter(label => typeof label === 'string');
  const assigned = new Set(catalogFields.map(field => form.elements[field].value.trim().toLowerCase()).filter(Boolean));
  for (const field of catalogFields) {
    if (form.elements[field].value.trim()) continue;
    const label = suggestions.find(value => !assigned.has(value.trim().toLowerCase()));
    if (label) {
      form.elements[field].value = label.slice(0, 90);
      assigned.add(label.trim().toLowerCase());
    }
  }
  const palette = [...new Set((detected.palette ?? []).filter(validBrandColor).map(hex => hex.toUpperCase()))].slice(0, 5);
  form.querySelector('[data-scan-palette]').innerHTML = palette.map(hex =>
    '<button type="button" data-brand-color="' + hex + '" class="settings-swatch" style="--swatch:' + hex +
    '"><span aria-hidden="true"></span>' + hex + '</button>').join('');
  updateSettingsPreview(form, true);
}

function showScanResult(form, detected, controls) {
  scanDrafts.set(form, { detected, controls });
  const result = form.querySelector('[data-scan-result]');
  result.hidden = false;
  const details = [detected.name, detected.businessType, ...(detected.palette ?? [])].filter(Boolean).join(' · ');
  const messages = details ? [details, ...(detected.diagnostics ?? [])] : detected.diagnostics ?? [];
  result.querySelector('[data-scan-diagnostics]').replaceChildren(...messages.map(message => {
    const line = document.createElement('li');
    line.textContent = message;
    return line;
  }));
}

async function handleWebsiteImport(button) {
  const form = button.form;
  if (!form?.isConnected || form.dataset.scanBusy || saving) return;
  const status = form.querySelector('[data-scan-status]');
  if (button.hasAttribute('data-scan-undo')) {
    const prior = scanDrafts.get(form);
    if (!prior) return;
    for (const [control, value] of prior.controls) {
      if (control.type === 'radio' || control.type === 'checkbox') control.checked = value;
      else control.value = value;
    }
    scanDrafts.delete(form);
    form.querySelector('[data-scan-result]').hidden = true;
    if (form.id === 'settings-form') {
      form.querySelector('[data-scan-palette]').replaceChildren();
      updateSettingsPreview(form, true);
    }
    status.textContent = 'Escaneo deshecho.';
    return;
  }
  let url;
  try { url = scanInputUrl(form.elements.scanUrl.value); }
  catch (error) { status.textContent = error.message; return; }
  form.dataset.scanBusy = 'true';
  button.disabled = true;
  status.textContent = 'Analizando sitio…';
  try {
    const inSettings = form.id === 'settings-form';
    const response = capabilities.scanWebsite ? await store.scanWebsite(url.href, inSettings ? current().id : undefined) :
      { detected: demoIdentity(url) };
    if (!form.isConnected || (!inSettings && !editor.open)) return;
    const detected = response.detected;
    const controls = scanControls(form).map(control =>
      [control, control.type === 'checkbox' || control.type === 'radio' ? control.checked : control.value]);
    if (inSettings) {
      applyDetectedIdentity(form, detected);
      status.textContent = 'Sugerencias en el borrador. Revísalas antes de guardar.';
    } else {
      if (detected.name) form.elements.name.value = String(detected.name).slice(0, 90);
      const templates = { Comercio: 'tienda', 'Restaurante / Cafetería': 'tienda', Servicios: 'servicios', Taller: 'taller' };
      if (Object.hasOwn(templates, detected.businessType)) form.elements.template.value = templates[detected.businessType];
      status.textContent = 'Revisa el nombre y la plantilla. La identidad quedará en borrador al crear el negocio.';
    }
    showScanResult(form, detected, controls);
  } catch (error) {
    if (form.isConnected) status.textContent = error.message || 'No pudimos analizar la página.';
  } finally {
    delete form.dataset.scanBusy;
    button.disabled = false;
  }
}

function settings(business) {
  const labels = moduleLabels(business);
  const modules = [
    ['catalog', 'catalogLabel', 'Catálogo', 'Productos, servicios y precios', '▤'],
    ['offers', 'offersLabel', 'Promociones', 'Ofertas que puedes publicar', '◇'],
    ['branches', 'branchesLabel', 'Sedes', 'Ubicaciones y horarios del negocio', '⌖'],
  ];
  return pageTitle('Configuración', 'Dale a tu panel la identidad de tu negocio.') +
    '<form id="settings-form" class="customization settings-layout">' +
    '<div class="settings-save"><div><strong>' + esc(business.name) + '</strong>' +
    '<span data-settings-status role="status"></span></div><div class="settings-save-actions">' +
    '<button type="button" class="subtle" data-settings-discard>Descartar</button>' +
    '<button type="submit" class="primary">Guardar cambios</button></div></div><div class="settings-stack">' +
    websiteImportCard() +
    (carnecolName(business.name) ? '<section class="settings-preset"><div><h2>Identidad Carnecol</h2>' +
      '<p>Aplica el logo, el rojo de marca y campos para tus cortes. Puedes editarlos antes de guardar.</p></div>' +
      '<button type="button" class="subtle" data-apply-carnecol>Aplicar identidad Carnecol</button></section>' : '') +
    '<section class="card settings-card settings-section" aria-labelledby="settings-identity">' +
      '<header><h2 id="settings-identity">Identidad y marca</h2><p>Estos cambios se reflejan en el resumen del negocio.</p></header>' +
      '<div class="fields">' +
      input('Nombre del negocio', 'name', business.name, 'required maxlength="90"') +
      input('Tipo de negocio', 'industry', business.industry, 'maxlength="90"') +
      input('Descripción en el resumen', 'summaryText', business.summaryText, 'maxlength="160" placeholder="Una frase sobre tu negocio"') +
      input('URL del logo', 'logo', business.logo, 'type="text" inputmode="url" maxlength="500" placeholder="https://… o /img/logo.png" aria-describedby="logo-help"') +
      '</div><div class="settings-logo-row"><div class="settings-logo-thumb">' +
      '<img data-settings-logo hidden alt="Logo del negocio" referrerpolicy="no-referrer">' +
      '<span class="hero-logo-fallback" aria-hidden="true"></span></div>' +
      '<div><p class="field-help" id="logo-help" role="status"></p><div class="settings-logo-actions">' +
      '<button type="button" class="subtle" data-settings-test-logo>Probar imagen</button>' +
      '<button type="button" class="subtle" data-settings-clear-logo>Limpiar URL</button></div></div></div>' +
      '<div class="settings-brand"><h3>Color de marca</h3><div class="settings-palette" role="group" aria-label="Colores de marca">' +
      (carnecolName(business.name) ? [[carnecolBrand.color, 'Rojo Carnecol'], ...brandPalettes] : brandPalettes)
        .map(([hex, name]) => '<button type="button" data-brand-color="' + hex +
        '" class="settings-swatch" style="--swatch:' + hex + '"><span aria-hidden="true"></span>' + esc(name) + '</button>').join('') +
      '</div><div class="settings-palette scan-palette" data-scan-palette></div><div class="settings-color-value">' + input('Color personalizado', 'color', business.color, 'type="color"') +
      input('Código hexadecimal', 'colorHex', business.color.toUpperCase(), 'pattern="#[0-9a-fA-F]{6}" maxlength="7" required spellcheck="false"') +
      '</div><div class="settings-color-value">' +
      input('Color secundario', 'secondaryColor', business.secondaryColor ?? defaultSecondary, 'type="color"') +
      input('Código hex del color secundario', 'secondaryHex', (business.secondaryColor ?? defaultSecondary).toUpperCase(),
        'pattern="#[0-9a-fA-F]{6}" maxlength="7" required spellcheck="false"') +
      '</div></div><div class="settings-brand"><h3>Estilo de portada</h3><div class="settings-hero-options" role="group" aria-label="Estilo de portada">' +
      headerStyles.map(style => '<label class="settings-hero-option" data-style="' + style + '"><input type="radio" name="headerStyle" value="' + style + '"' +
        ((business.headerStyle ?? 'classic') === style ? ' checked' : '') + '><span class="settings-hero-sample" aria-hidden="true"></span>' +
        '<strong>' + headerStyleLabels[style] + '</strong><small>' + headerStyleDetails[style] + '</small></label>').join('') +
      '</div></div></section>' +
    '<section class="card settings-card settings-section" aria-labelledby="settings-contact">' +
      '<header><h2 id="settings-contact">Contacto y sitio web</h2><p>Datos de contacto del negocio y enlace para el código QR.</p></header><div class="fields">' +
      input('Correo', 'email', business.email, 'type="email" maxlength="90"') +
      input('WhatsApp o teléfono', 'phone', business.phone, 'type="tel" maxlength="90"') +
      input('Sitio web del negocio', 'siteUrl', business.siteUrl, 'type="url" maxlength="500" placeholder="https://tu-negocio.com" pattern="https://.+"') +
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
    '</div>' +
    '<section class="card settings-card customization-preview settings-section" aria-labelledby="settings-preview-title">' +
      '<header class="settings-preview-heading"><h2 id="settings-preview-title">Vista previa</h2>' +
      '<span class="settings-preview-badge" data-settings-preview-status></span></header>' +
      '<div class="settings-preview-shell"><div class="settings-preview-top"><span aria-hidden="true">▦</span> Resumen</div>' +
      '<div class="preview-brand"><div class="hero-identity">' +
      '<img data-settings-logo hidden alt="" referrerpolicy="no-referrer"><span class="hero-logo-fallback" aria-hidden="true"></span>' +
      '<div><small id="preview-industry" class="hero-industry"></small><strong id="preview-business-name"></strong></div></div>' +
      '<p id="preview-description" class="hero-description"></p></div>' +
      '<ul class="preview-menu" id="preview-menu" aria-label="Menú de ejemplo"></ul>' +
      '<div id="preview-catalog" class="settings-preview-catalog"><h3 id="preview-catalog-label"></h3>' +
      '<p>' + esc(business.catalog.find(item => item.active)?.name ?? 'Ficha de ejemplo') + '</p>' +
      '<ul id="preview-catalog-fields" aria-label="Campos de la ficha"></ul></div></div>' +
    '</section></form>';
}

const settingsSnapshots = new WeakMap();
const logoPreviews = new WeakMap();

function settingsSnapshot(form) {
  const values = new FormData(form);
  return JSON.stringify([
    ...businessSettings.map(key => String(values.get(key) ?? '').trim()),
    ...moduleKeys.map(key => values.has(key)), form.elements.colorHex.value.trim().toLowerCase(), form.elements.secondaryHex.value.trim().toLowerCase(),
  ]);
}

function settingsIsDirty(form) {
  return settingsSnapshots.get(form) !== settingsSnapshot(form);
}

function settingsLogoUrl(input) {
  const text = input.trim();
  if (!text) return '';
  if (text.startsWith('//') || text.includes('\\')) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^https:\/\//i.test(text)) return null;
  const url = URL.parse(text, location.origin + '/');
  return url && validLogo(url.href) && /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(url.pathname) ? url.href : null;
}

function updateSettingsSaveState(form, feedback = '') {
  const dirty = settingsIsDirty(form);
  const busy = form.dataset.saving === 'true';
  const mode = busy ? 'saving' : dirty ? 'draft' : 'saved';
  if (dirty) delete form.dataset.savedFeedback;
  else if (feedback) form.dataset.savedFeedback = feedback;
  const save = form.querySelector('[type="submit"]');
  const pendingLogo = logoPreviews.get(form)?.state === 'loading' &&
    form.elements.logo.value.trim() !== form.elements.logo.defaultValue.trim();
  const status = form.querySelector('[data-settings-status]');
  const previewStatus = form.querySelector('[data-settings-preview-status]');
  status.dataset.state = mode;
  status.textContent = (mode === 'saved' && form.dataset.savedFeedback) || { saving: 'Guardando configuración…', draft: 'Cambios sin guardar', saved: 'Sin cambios pendientes' }[mode];
  previewStatus.dataset.state = mode;
  previewStatus.textContent = dirty ? 'Borrador' : 'Guardado';
  save.textContent = busy ? 'Guardando…' : 'Guardar cambios';
  save.disabled = busy || !dirty || pendingLogo || subscriptionReadOnly();
  form.querySelector('[data-settings-discard]').disabled = busy || !dirty || subscriptionReadOnly();
}

function showSettingsLogo(form, state) {
  const preview = logoPreviews.get(form);
  if (!preview) return;
  preview.state = state;
  const input = form.elements.logo;
  const changed = input.value.trim() !== input.defaultValue.trim();
  input.setCustomValidity(changed && ['invalid', 'failed'].includes(state) ?
    'Corrige el enlace del logo o pulsa Limpiar URL.' : '');
  const sourceReady = state === 'ready';
  for (const image of form.querySelectorAll('[data-settings-logo]')) {
    image.hidden = !sourceReady;
    image.nextElementSibling.hidden = sourceReady;
  }
  const help = form.querySelector('#logo-help');
  help.dataset.state = state;
  help.textContent = {
    empty: 'Se muestra la inicial del negocio.',
    invalid: 'Usa un enlace directo a una imagen PNG, JPG, WebP, GIF, AVIF o SVG. Las imágenes externas deben usar HTTPS.',
    loading: 'Cargando la imagen…',
    failed: 'No se pudo cargar la imagen. La vista previa muestra la inicial. Puedes corregir el enlace o limpiarlo.',
    ready: 'Imagen cargada.',
  }[state];
  updateSettingsSaveState(form);
}

function refreshSettingsLogo(form, force = false) {
  const input = form.elements.logo;
  const source = settingsLogoUrl(input.value);
  const previous = logoPreviews.get(form);
  if (!force && previous && previous.value === input.value.trim()) return;
  clearTimeout(previous?.timer);
  const request = { value: input.value.trim() };
  logoPreviews.set(form, request);
  const images = [...form.querySelectorAll('[data-settings-logo]')];
  for (const image of images) image.removeAttribute('src');
  if (!source) {
    showSettingsLogo(form, source === '' ? 'empty' : 'invalid');
    return;
  }

  showSettingsLogo(form, 'loading');
  const probe = new Image();
  probe.referrerPolicy = 'no-referrer';
  const target = new URL(source);
  if (force) target.searchParams.set('oficio-logo-preview', Date.now().toString(36));
  function finish(state) {
    if (logoPreviews.get(form) !== request || request.state !== 'loading' || !form.isConnected) return;
    clearTimeout(request.timer);
    if (state === 'ready') {
      for (const image of images) image.src = target.href;
    }
    showSettingsLogo(form, state);
  }
  request.timer = setTimeout(() => finish('failed'), 8000);
  probe.onload = () => finish(probe.naturalWidth ? 'ready' : 'failed');
  probe.onerror = () => finish('failed');
  probe.src = target.href;
}

function updateSettingsPreview(form, refreshLogo = false) {
  const values = Object.fromEntries(new FormData(form));
  applyBrandTheme(values);
  const preview = form.querySelector('.customization-preview');
  preview.style.setProperty('--accent', values.color);
  form.style.setProperty('--draft-color', values.color);
  preview.querySelector('.preview-brand').dataset.headerStyle = values.headerStyle;
  $('#preview-catalog').hidden = !values.catalog;
  $('#preview-catalog-fields').innerHTML = catalogFields.map(key => values[key].trim()).filter(Boolean)
    .map(label => '<li>' + esc(label) + '</li>').join('');
  const name = values.name.trim() || 'Tu negocio';
  $('#preview-business-name').textContent = name;
  $('#breadcrumb-business').textContent = name;
  $('#avatar').textContent = initials(name);
  $('#preview-industry').textContent = values.industry.trim();
  $('#preview-description').textContent = values.summaryText.trim() || defaultSummary;
  for (const fallback of form.querySelectorAll('.hero-logo-fallback')) fallback.textContent = initials(name);
  for (const swatch of form.querySelectorAll('[data-brand-color]')) {
    swatch.setAttribute('aria-pressed', String(swatch.dataset.brandColor.toLowerCase() === values.color.toLowerCase()));
  }
  const labels = moduleLabels(Object.fromEntries(['catalogLabel', 'offersLabel', 'branchesLabel'].map(key => [key, values[key].trim()])));
  $('#preview-catalog-label').textContent = labels.catalog;
  $('#preview-menu').innerHTML = ['Resumen', ...moduleKeys.filter(key => values[key]).map(key => labels[key]), 'Configuración', 'Conectar sitio web']
    .map(label => '<li>' + esc(label) + '</li>').join('');
  if (refreshLogo) refreshSettingsLogo(form);
  updateSettingsSaveState(form);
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

function renderNavigation(allowed, labels) {
  const desktop = {
    ...labels,
    catalog: ['Productos', 'Catálogo'].includes(labels.catalog) ? 'Catálogo y precios' : labels.catalog,
    branches: labels.branches === 'Sedes' ? 'Sedes y horarios' : labels.branches,
  };
  const mobile = { home: 'Resumen', catalog: labels.catalog === 'Productos' ? 'Catálogo' : labels.catalog,
    branches: labels.branches, settings: 'Config.' };
  const link = (key, label) => '<a href="#' + (key === 'home' ? 'inicio' : key) + '" aria-label="' + esc(desktop[key]) + '"' +
    (key === section ? ' aria-current="page"' : '') + '><span aria-hidden="true">' + symbols[key] + '</span>' +
    '<span class="nav-label">' + esc(label) + '</span></a>';
  $('#nav').innerHTML = allowed.map(key => link(key, desktop[key])).join('');
  const extra = allowed.filter(key => !Object.hasOwn(mobile, key));
  $('#mobile-nav').hidden = false;
  $('#mobile-nav').innerHTML = allowed.filter(key => Object.hasOwn(mobile, key)).map(key => link(key, mobile[key])).join('') +
    (extra.length ? '<details class="more-nav"><summary' + (extra.includes(section) ? ' class="more-current"' : '') +
      '><span aria-hidden="true">⋯</span><span>Más</span></summary><div>' +
      extra.map(key => link(key, desktop[key])).join('') + '</div></details>' : '');
}

function render() {
  ({ role } = store);
  if (!role || !current()) delete document.documentElement.dataset.brand;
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
  applyBrandTheme(business);
  $('#business').innerHTML = multipleBusinesses ? businesses.map(item =>
    '<option value="' + esc(item.id) + '"' + (business.id === item.id ? ' selected' : '') + '>' + esc(item.name) + '</option>').join('') : '';
  renderNavigation(allowed, labels);
  $('#breadcrumb-business').textContent = business.name;
  $('#breadcrumb-section').textContent = labels[section];
  $('#avatar').textContent = initials(business.name);
  $('#mode').textContent = store.modeLabel;
  $('#logout').hidden = !capabilities.logout;
  $('#create-business').hidden = !store.canCreateBusiness;
  $('#download-business').hidden = role !== 'admin';
  main.innerHTML = section === 'home' ? summary(business, labels) : section === 'settings' ? settings(business) :
    section === 'website' ? websiteSettings(business) : collection(business, section, labels[section]);
  if (section === 'settings') {
    const form = $('#settings-form');
    settingsSnapshots.set(form, settingsSnapshot(form));
    updateSettingsPreview(form, true);
    if (createdIdentityDraft?.businessId === business.id) {
      const controls = scanControls(form).map(control => [control, control.type === 'radio' || control.type === 'checkbox' ? control.checked : control.value]);
      applyDetectedIdentity(form, createdIdentityDraft.detected);
      showScanResult(form, createdIdentityDraft.detected, controls);
      createdIdentityDraft = undefined;
    }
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
    websiteImportCard() + input('Nombre del negocio', 'name', '', 'required maxlength="90" autofocus placeholder="Por ejemplo, Estudio Norte" aria-describedby="dialog-notice"') +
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
    const detected = scanDrafts.get(form)?.detected;
    const persisted = await store.createBusiness(name, template);
    editor.close();
    if (detected) {
      createdIdentityDraft = { businessId: current().id, detected: { ...detected, name } };
      if (location.hash === '#settings') navigate();
      else location.hash = 'settings';
      return;
    }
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
  if (settingsSnapshots.has(form)) updateSettingsSaveState(form);
  try { await action(new FormData(form)); }
  catch (error) { reportError(error); }
  finally {
    saving = false;
    delete form.dataset.saving;
    form.removeAttribute('aria-busy');
    for (const button of buttons) button.disabled = false;
    if (form.isConnected && settingsSnapshots.has(form)) updateSettingsSaveState(form);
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
    if (event.target.name === 'logo') {
      const prior = logoPreviews.get(settingsForm);
      clearTimeout(prior?.timer);
      logoPreviews.set(settingsForm, { value: null, state: 'loading',
        timer: setTimeout(() => refreshSettingsLogo(settingsForm), 340) });
      showSettingsLogo(settingsForm, 'loading');
    }
    if (event.target.name === 'color') settingsForm.elements.colorHex.value = event.target.value.toUpperCase();
    if (event.target.name === 'colorHex' && event.target.validity.valid) settingsForm.elements.color.value = event.target.value;
    if (event.target.name === 'secondaryColor') settingsForm.elements.secondaryHex.value = event.target.value.toUpperCase();
    if (event.target.name === 'secondaryHex' && event.target.validity.valid) settingsForm.elements.secondaryColor.value = event.target.value;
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

main.addEventListener('click', async event => {
  const scanButton = event.target.closest('[data-scan-website], [data-scan-undo]');
  if (scanButton) { await handleWebsiteImport(scanButton); return; }
  if (event.target.closest('#download-qr')) { downloadQr(); return; }
  if (event.target.closest('#open-csv') && !saving && access(role, 'catalog') && !subscriptionReadOnly()) { openCsv(); return; }
  if (event.target.closest('#copy-business-summary')) {
    await copyBusinessSummary();
    return;
  }
  const settingsAction = event.target.closest('[data-settings-discard], [data-settings-test-logo], [data-settings-clear-logo]');
  if (settingsAction) {
    const form = settingsAction.form;
    if (settingsAction.hasAttribute('data-settings-discard')) {
      form.reset();
      scanDrafts.delete(form);
      form.querySelector('[data-scan-palette]').replaceChildren();
      form.querySelector('[data-scan-result]').hidden = true;
      form.querySelector('[data-scan-status]').textContent = '';
      form.elements.logo.setCustomValidity('');
      updateSettingsPreview(form, true);
      notice('Se restauró la configuración guardada.');
    } else if (settingsAction.hasAttribute('data-settings-clear-logo')) {
      form.elements.logo.value = '';
      updateSettingsPreview(form, true);
    } else {
      refreshSettingsLogo(form, true);
    }
    return;
  }
  const preset = event.target.closest('[data-apply-carnecol]');
  if (preset) {
    const form = preset.form;
    for (const [key, value] of Object.entries(carnecolBrand)) form.elements[key].value = value;
    form.elements.colorHex.value = carnecolBrand.color.toUpperCase();
    form.elements.secondaryHex.value = carnecolBrand.secondaryColor.toUpperCase();
    updateSettingsPreview(form, true);
    notice('Identidad de Carnecol aplicada a la vista previa. Guarda para usarla en el panel.');
    return;
  }
  const color = event.target.closest('[data-brand-color]');
  if (color) {
    const form = color.form;
    form.elements.color.value = color.dataset.brandColor;
    form.elements.colorHex.value = color.dataset.brandColor.toUpperCase();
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
  if (settingsSnapshots.has(form) && form.querySelector('[type="submit"]').disabled) return;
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
    if (config.logo) config.logo = settingsLogoUrl(config.logo) ?? config.logo;
    if (!config.name || !config.catalogLabel) throw new Error('Completa el nombre del negocio y del catálogo.');
    config.modules = Object.fromEntries(moduleKeys.map(key => [key, values.has(key)]));
    const persisted = await store.saveBusiness({ ...business, ...config }, 'settings');
    render();
    const message = persisted ? 'Configuración guardada' : 'Cambio aplicado durante esta visita';
    updateSettingsSaveState($('#settings-form'), message);
    notice(message + '.');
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
  const scanButton = event.target.closest('[data-scan-website], [data-scan-undo]');
  if (scanButton) { void handleWebsiteImport(scanButton); return; }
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

addEventListener('hashchange', navigate);
try { await store.load({ recoveryPending: !!emailToken || expiredRecovery }); }
catch (error) { reportError(error); }
navigate();
