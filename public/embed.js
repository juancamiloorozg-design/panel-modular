(() => {
  const script = document.currentScript;
  const host = script && script.parentElement;
  if (!host) return;
  const key = script.dataset.catalogo;
  if (!/^[a-f0-9]{48}$/.test(key ?? '')) return;
  const endpoint = new URL('/api/public/website/' + key, script.src);
  const root = document.createElement('section');
  root.className = 'oficio-catalogo';
  root.setAttribute('aria-live', 'polite');
  script.before(root);
  const put = (parent, tag, text) => {
    const element = document.createElement(tag);
    element.textContent = text;
    parent.append(element);
    return element;
  };
  fetch(endpoint, { credentials: 'omit' }).then(response => {
    if (!response.ok) throw new Error('Catálogo no disponible');
    return response.json();
  }).then(site => {
    put(root, 'h2', site.headline);
    if (site.intro) put(root, 'p', site.intro);
    if (!site.catalog) return;
    const currency = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
    put(root, 'h3', site.catalog.title);
    const list = document.createElement('ul');
    root.append(list);
    for (const item of site.catalog.items) {
      const row = put(list, 'li', item.name + ' · ' + currency.format(item.price));
      for (const field of item.fields) put(row, 'span', ' · ' + field.label + ': ' + field.value);
    }
  }).catch(() => put(root, 'p', 'El catálogo no está disponible en este momento.'));
})();
