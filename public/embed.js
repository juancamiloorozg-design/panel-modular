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
    const offers = Array.isArray(site.offers) ? site.offers : [];
    const popup = offers.find(item => item.placement === 'popup');
    if (popup) {
      const dialog = document.createElement('dialog');
      dialog.style.cssText = 'width:min(92vw,640px);max-height:90dvh;overflow:auto;border:0;border-radius:16px;padding:24px;color:#28191b;background:#fff';
      const close = put(dialog, 'button', 'Cerrar');
      close.type = 'button';
      close.addEventListener('click', () => dialog.close());
      const heading = put(dialog, 'h2', popup.name);
      heading.id = 'oficio-promocion-titulo-' + key;
      dialog.setAttribute('aria-labelledby', heading.id);
      if (/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(popup.image ?? '')) {
        const image = document.createElement('img');
        image.src = popup.image;
        image.alt = popup.name;
        image.style.cssText = 'display:block;width:100%;height:auto;border-radius:10px';
        dialog.append(image);
      }
      if (popup.description) put(dialog, 'p', popup.description);
      if (popup.discount > 0) put(dialog, 'p', popup.discount + ' % de descuento');
      dialog.addEventListener('close', () => dialog.remove(), { once: true });
      root.append(dialog);
      dialog.showModal();
    }
    const listed = offers.filter(item => item.placement !== 'popup');
    if (listed.length) {
      put(root, 'h3', site.labels.offers);
      const promotions = document.createElement('ul');
      root.append(promotions);
      for (const offer of listed) {
        const row = put(promotions, 'li', offer.name);
        if (/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(offer.image ?? '')) {
          const image = document.createElement('img');
          image.src = offer.image;
          image.alt = offer.name;
          image.style.cssText = 'display:block;max-width:min(100%,360px);height:auto';
          image.loading = 'lazy';
          row.append(image);
        }
        if (offer.description) put(row, 'p', offer.description);
        if (offer.discount > 0) put(row, 'p', offer.discount + ' % de descuento');
      }
    }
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
