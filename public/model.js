const make = (id, name, detail, value, active = true, extra = '') => ({ id, name, detail, value, active, extra });

export function formatPersonName(value) {
  if (typeof value !== 'string') return '';
  const particles = new Set(['de', 'del', 'la', 'las', 'los', 'y']);
  return value.trim().replace(/\s+/gu, ' ').split(' ').map((word, index) => {
    const lower = word.toLocaleLowerCase('es');
    if (index > 0 && particles.has(lower)) return lower;
    return word.replace(/\p{L}+/gu, part => {
      const small = part.toLocaleLowerCase('es');
      const uniform = part === small || part === part.toLocaleUpperCase('es');
      const letters = Array.from(uniform ? small : part);
      return letters[0].toLocaleUpperCase('es') + letters.slice(1).join('');
    });
  }).join(' ');
}

export const seed = [
  {
    id: 'mercado', name: 'Mercado Raíz', industry: 'Tienda de alimentos', color: '#1c5746',
    logo: '', email: 'hola@mercadoraiz.example', phone: '', catalogLabel: 'Productos', fieldLabel: 'Unidad de venta',
    modules: { catalog: true, offers: true, branches: true },
    catalog: [
      make('m1', 'Café de origen', 'Bebidas', 32000, true, '250 g'),
      make('m2', 'Granola de la casa', 'Despensa', 18500, true, '400 g'),
      make('m3', 'Miel de flores', 'Despensa', 24000, true, 'Frasco de 300 g'),
      make('m4', 'Pan de masa madre', 'Panadería', 12500, true, 'Unidad'),
      make('m5', 'Chocolate al 70 %', 'Despensa', 16000, false, '80 g'),
    ],
    offers: [make('o1', 'Desayuno Raíz', 'Café y granola', 15), make('o2', 'Fin de semana', 'Selección de panadería', 10, false)],
    branches: [make('b1', 'Mercado Raíz Centro', 'Calle 45 · Barranquilla', 'Lun–sáb, 8:00 a. m. – 6:00 p. m.'), make('b2', 'Mercado Raíz Norte', 'Villa Santos · Barranquilla', 'Lun–sáb, 9:00 a. m. – 7:00 p. m.')],
  },
  {
    id: 'barberia', name: 'Distrito Barber', industry: 'Barbería', color: '#59428d',
    logo: '', email: 'hola@distritobarber.example', phone: '', catalogLabel: 'Servicios', fieldLabel: 'Duración',
    modules: { catalog: true, offers: false, branches: true },
    catalog: [
      make('s1', 'Corte clásico', 'Cabello', 35000, true, '40 min'),
      make('s2', 'Perfilado de barba', 'Barba', 22000, true, '25 min'),
      make('s3', 'Corte y barba', 'Paquetes', 52000, true, '60 min'),
    ],
    offers: [],
    branches: [make('b3', 'Distrito Barber Estudio', 'El Prado · Barranquilla', 'Mar–sáb, 10:00 a. m. – 8:00 p. m.')],
  },
];

export const moduleKeys = ['catalog', 'offers', 'branches'];
export const brandPalettes = [
  ['#059669', 'Esmeralda'], ['#2563EB', 'Cobalto'], ['#D97706', 'Terracota'], ['#4F46E5', 'Índigo'], ['#BE123C', 'Vino'],
];
export const catalogFields = ['fieldLabel', 'fieldTwo', 'fieldThree'];
export const recordFields = ['extra', 'extraTwo', 'extraThree'];
export const businessSettings = [
  'name', 'industry', 'logo', 'color', 'summaryText', 'email', 'phone', 'siteUrl', 'catalogLabel', 'offersLabel', 'branchesLabel', ...catalogFields,
];

export function moduleLabels(business) {
  return {
    catalog: business.catalogLabel || 'Catálogo',
    offers: business.offersLabel || 'Promociones',
    branches: business.branchesLabel || 'Sedes',
  };
}

export function access(role, section) {
  return role === 'admin' || (role === 'editor' && section !== 'settings' && section !== 'website');
}

export function validHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

export const validLogo = validHttpsUrl;

const templates = {
  tienda: ['Comercio', 'Productos', 'Unidad de venta', '#1c5746', true],
  servicios: ['Servicios', 'Servicios', 'Duración', '#59428d', false],
  taller: ['Taller mecánico', 'Servicios', 'Duración estimada', '#32516e', false],
  blanco: ['', 'Catálogo', '', '#1c5746', false],
};

export const templateOptions = [
  { value: 'blanco', label: 'Empezar desde cero', detail: 'Elige los módulos y el nombre de tu catálogo en Configuración.' },
  { value: 'servicios', label: 'Servicios', detail: 'Catálogo de servicios con duración y módulo de sedes.' },
  { value: 'tienda', label: 'Comercio', detail: 'Catálogo de productos, promociones y sedes.' },
  { value: 'taller', label: 'Taller', detail: 'Catálogo de servicios con duración estimada y módulo de sedes.' },
];

export function businessDraftIssues(name, template) {
  const issues = {};
  if (typeof name !== 'string' || !name.trim()) issues.name = 'Escribe un nombre para tu negocio.';
  else if (name.trim().length > 90) issues.name = 'El nombre puede tener hasta 90 caracteres.';
  if (!Object.hasOwn(templates, template)) issues.template = 'Elige una plantilla o selecciona «Empezar desde cero».';
  return issues;
}

export function newBusiness(id, name, template) {
  if (!Object.hasOwn(templates, template)) return null;
  const [industry, catalogLabel, fieldLabel, color, offers] = templates[template];
  return {
    id, name, industry, color, catalogLabel, fieldLabel, fieldTwo: '', fieldThree: '',
    logo: '', email: '', phone: '', catalog: [], offers: [], branches: [],
    modules: { catalog: template !== 'blanco', offers, branches: template !== 'blanco' },
  };
}

export const offerImageLimit = 100000;
export const productImageLimit = 45000;
export const offerImagesBudget = 1300000;

function validRecordImage(image = '', limit = offerImageLimit) {
  return typeof image === 'string' && image.length <= limit &&
    (!image || /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(image));
}
export const offerFields = ['image', 'startsAt', 'endsAt', 'placement'];

function validOfferDate(value) {
  if (value === '') return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false;
  const date = new Date(value + 'Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 16) === value;
}

function validOffer(item) {
  const { image = '', startsAt = '', endsAt = '', placement = 'list' } = item;
  return validRecordImage(image) &&
    validOfferDate(startsAt) && validOfferDate(endsAt) &&
    (!startsAt || !endsAt || startsAt < endsAt) && ['list', 'popup'].includes(placement);
}

export function offerStatus(item, now = Date.now()) {
  if (!item.active) return 'Inactiva';
  if (item.endsAt && now >= Date.parse(item.endsAt + ':00-05:00')) return 'Finalizada';
  if (item.startsAt && now < Date.parse(item.startsAt + ':00-05:00')) return 'Programada';
  return 'Vigente';
}

export function normalizeBranchWhatsapp(value = '') {
  const digits = value.trim().replace(/[\s()+-]/g, '');
  if (!value.trim()) return '';
  if (/^3\d{9}$/.test(digits)) return '57' + digits;
  return /^573\d{9}$/.test(digits) ? digits : null;
}

export function validateBusiness(input, id) {
  const str = (value, max) => typeof value === 'string' && value.length <= max;
  const settings = ['name', 'industry', 'catalogLabel', 'fieldLabel', 'email', 'phone'];
  if (!input || !settings.every(key => str(input[key], 90)) || !input.name.trim() || !input.catalogLabel.trim()) return false;
  if (typeof input.color !== 'string' || !/^#[a-f0-9]{6}$/i.test(input.color) || input.id !== id || !str(input.logo, 500)) return false;
  const optionalLabels = ['offersLabel', 'branchesLabel', ...catalogFields.slice(1)];
  if (!/^[a-z0-9-]{1,80}$/.test(id) || !optionalLabels.every(key => str(input[key] ?? '', 90))) return false;
  if (!str(input.summaryText ?? '', 160)) return false;
  if (input.logo && !validLogo(input.logo)) return false;
  if (input.siteUrl !== undefined && (!str(input.siteUrl, 500) || (input.siteUrl && !validHttpsUrl(input.siteUrl)))) return false;
  if (!Array.isArray(input.catalog) || !Array.isArray(input.offers) ||
      input.catalog.length > 500 || input.offers.length > 500 ||
      !input.catalog.every(item => item && validRecordImage(item.image, productImageLimit)) ||
      !input.offers.every(item => item && validOffer(item)) ||
      [...input.catalog, ...input.offers].reduce((size, item) => size + (item.image?.length ?? 0), 0) > offerImagesBudget) return false;
  return moduleKeys.every(key => typeof input.modules?.[key] === 'boolean' &&
    Array.isArray(input[key]) && input[key].length <= 500 &&
    new Set(input[key].map(item => item?.id)).size === input[key].length &&
    input[key].every(item => item && recordFields.slice(1).every(field => str(item[field] ?? '', 160)) && str(item.id, 80) && item.id.trim() && str(item.name, 100) &&
      item.name.trim() && str(item.detail, 160) && str(item.extra, 160) && typeof item.active === 'boolean' &&
      (key === 'branches' ? str(item.value, 160) && normalizeBranchWhatsapp(item.extra) !== null :
        Number.isFinite(item.value) && item.value >= 0 && item.value <= (key === 'offers' ? 100 : 1000000000))));
}

export function businessShareText(business) {
  const line = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  const blocks = [line(business.name)];
  if (business.modules.catalog) {
    const names = business.catalog.filter(item => item.active).map(item => '• ' + line(item.name));
    if (names.length) blocks.push([line(moduleLabels(business).catalog), ...names].join('\n'));
  }
  const contact = [
    business.phone && 'Teléfono / WhatsApp: ' + line(business.phone),
    business.email && 'Correo: ' + line(business.email),
    business.siteUrl && validHttpsUrl(business.siteUrl) && 'Sitio web: ' + line(business.siteUrl),
  ].filter(Boolean);
  if (contact.length) blocks.push(contact.join('\n'));
  return blocks.join('\n\n');
}


export const websiteDefaults = {
  headline: '', intro: '', layout: 'cards',
  catalog: true, offers: false, branches: false, customFields: false,
};

export function publicWebsite(business, settings) {
  return {
    version: 1,
    name: business.name,
    headline: settings.headline || business.name,
    intro: settings.intro,
    color: business.color,
    logo: business.logo,
    layout: settings.layout,
    labels: moduleLabels(business),
    catalog: settings.catalog && business.modules.catalog ? {
      title: business.catalogLabel,
      items: business.catalog.filter(item => item.active).map(item => ({
        name: item.name, category: item.detail, price: item.value,
        ...(item.image ? { image: item.image } : {}),
        fields: settings.customFields ? catalogFields.flatMap((field, index) =>
          business[field] && item[recordFields[index]] ? [{ label: business[field], value: item[recordFields[index]] }] : []) : [],
      })),
    } : null,
    offers: settings.offers && business.modules.offers ? business.offers.filter(item => offerStatus(item) === 'Vigente').map(item => ({
      name: item.name, description: item.detail, discount: item.value,
      ...(item.image ? { image: item.image } : {}),
      ...(item.placement === 'popup' ? { placement: 'popup', id: item.id, ...(item.endsAt ? { endsAt: item.endsAt + ':00-05:00' } : {}) } : {}),
    })) : null,
    branches: settings.branches && business.modules.branches ? business.branches.filter(item => item.active).map(item => ({
      name: item.name, address: item.detail, hours: item.value,
      ...(normalizeBranchWhatsapp(item.extra) ? { whatsapp: normalizeBranchWhatsapp(item.extra) } : {}),
    })) : null,
  };
}

export function validateWebsite(settings) {
  return settings && typeof settings.headline === 'string' && settings.headline.length <= 90 &&
    typeof settings.intro === 'string' && settings.intro.length <= 280 &&
    ['cards', 'list'].includes(settings.layout) &&
    ['catalog', 'offers', 'branches', 'customFields'].every(key => typeof settings[key] === 'boolean');
}
