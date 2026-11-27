const make = (id, name, detail, value, active = true, extra = '') => ({ id, name, detail, value, active, extra });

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

export function moduleLabels(business) {
  return { catalog: business.catalogLabel, offers: 'Promociones', branches: 'Sedes' };
}

export function access(role, section) {
  return role === 'admin' || (role === 'editor' && section !== 'settings');
}

export function validateBusiness(input, id) {
  const str = (value, max) => typeof value === 'string' && value.trim().length <= max;
  const settings = ['name', 'industry', 'catalogLabel', 'fieldLabel', 'email', 'phone'];
  if (!input || !settings.every(key => str(input[key], 90)) || !input.name.trim() || !input.catalogLabel.trim()) return false;
  if (!/^#[a-f0-9]{6}$/i.test(input.color) || input.id !== id || !str(input.logo, 500)) return false;
  if (input.logo && !/^https:\/\/[^\s]+$/i.test(input.logo)) return false;
  return moduleKeys.every(key => typeof input.modules?.[key] === 'boolean' &&
    Array.isArray(input[key]) && input[key].length <= 500 &&
    new Set(input[key].map(item => item?.id)).size === input[key].length &&
    input[key].every(item => item && str(item.id, 80) && item.id.trim() && str(item.name, 100) &&
      item.name.trim() && str(item.detail, 160) && str(item.extra, 160) && typeof item.active === 'boolean' &&
      (key === 'branches' ? str(item.value, 160) :
        Number.isFinite(item.value) && item.value >= 0 && item.value <= (key === 'offers' ? 100 : 1000000000))));
}
