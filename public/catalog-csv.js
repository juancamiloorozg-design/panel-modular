export const maxCsvLength = 512 * 1024;
const header = ['nombre', 'categoria', 'precio', 'estado'];
const activeValues = new Map([['activo', true], ['activa', true], ['active', true], ['inactivo', false], ['inactiva', false], ['inactive', false]]);

function readRows(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let closed = false;
  const finishField = () => { row.push(field); field = ''; closed = false; };
  const finishRow = () => { finishField(); rows.push(row); row = []; };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[index + 1] === '"') { field += '"'; index++; }
      else { quoted = false; closed = true; }
    } else if (char === delimiter) finishField();
    else if (char === '\n') finishRow();
    else if (closed && char !== ' ' && char !== '\t') throw new Error('Revisa las comillas de la fila ' + (rows.length + 1) + '.');
    else if (char === '"') {
      if (field.trim()) throw new Error('Revisa las comillas de la fila ' + (rows.length + 1) + '.');
      field = '';
      quoted = true;
    } else if (!closed) field += char;
  }
  if (quoted) throw new Error('Hay un campo entre comillas sin cerrar en la fila ' + (rows.length + 1) + '.');
  if (field || row.length || closed) finishRow();
  return rows;
}

export function parseCatalogCsv(input) {
  if (typeof input !== 'string' || input.length > maxCsvLength) throw new Error('El CSV debe tener menos de 512 KB.');
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const firstLine = text.split('\n').find(value => value.trim()) ?? '';
  const unquoted = firstLine.replace(/"(?:[^"]|"")*"/g, '');
  const delimiter = unquoted.includes(';') && !unquoted.includes(',') ? ';' : ',';
  const rows = readRows(text, delimiter);
  const entries = [];
  let first = true;
  for (const [index, row] of rows.entries()) {
    if (!row.some(value => value.trim())) continue;
    const values = row.map(value => value.trim().replace(/\s+/g, ' '));
    if (first && header.every((label, i) => values[i]?.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '') === label)) {
      if (values.length !== 4) throw new Error('El encabezado debe tener cuatro columnas.');
      first = false;
      continue;
    }
    first = false;
    const [name, detail, price, state] = values;
    const prefix = 'Fila ' + (index + 1) + ': ';
    if (values.length !== 4) throw new Error(prefix + 'usa cuatro columnas: nombre, categoria, precio, estado.');
    if (!name || name.length > 100) throw new Error(prefix + 'el nombre debe tener entre 1 y 100 caracteres.');
    if (detail.length > 160) throw new Error(prefix + 'la categoría puede tener hasta 160 caracteres.');
    if (!/^\d+$/.test(price) || Number(price) > 1_000_000_000) throw new Error(prefix + 'usa un precio entero entre 0 y 1000000000, sin símbolos.');
    const active = activeValues.get(state.toLowerCase());
    if (active === undefined) throw new Error(prefix + 'el estado debe ser activo o inactivo.');
    entries.push({ name, detail, value: Number(price), active, extra: '', extraTwo: '', extraThree: '' });
    if (entries.length > 500) throw new Error('Puedes importar hasta 500 filas por lote.');
  }
  if (!entries.length) throw new Error('Agrega al menos una fila de catálogo para previsualizar.');
  return entries;
}
