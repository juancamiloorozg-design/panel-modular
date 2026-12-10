// QR Code Model 2, corrección L. Parámetros de bloques y colocación según ISO/IEC 18004.
const paritySize = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30];
const blockCount = [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25];

function totalWords(version) {
  const centers = Math.floor(version / 7) + 2;
  const alignment = version === 1 ? 0 : (25 * centers - 10) * centers - 55;
  return Math.floor(((16 * version + 128) * version + 64 - alignment - (version >= 7 ? 36 : 0)) / 8);
}

function multiply(a, b) {
  let result = 0;
  while (b) {
    if (b & 1) result ^= a;
    a <<= 1;
    if (a & 256) a ^= 0x11d;
    b >>>= 1;
  }
  return result;
}

function generator(degree) {
  let polynomial = [1];
  let root = 1;
  for (let index = 0; index < degree; index++) {
    const next = new Uint8Array(polynomial.length + 1);
    for (let term = 0; term < polynomial.length; term++) {
      next[term] ^= polynomial[term];
      next[term + 1] ^= multiply(polynomial[term], root);
    }
    polynomial = next;
    root = multiply(root, 2);
  }
  return polynomial.slice(1);
}

function parity(bytes, polynomial) {
  const result = new Uint8Array(polynomial.length);
  for (const byte of bytes) {
    const factor = byte ^ result[0];
    result.copyWithin(0, 1);
    result[result.length - 1] = 0;
    for (let i = 0; i < result.length; i++) result[i] ^= multiply(polynomial[i], factor);
  }
  return result;
}

function interleave(bytes, version) {
  const count = blockCount[version];
  const degree = paritySize[version];
  const shortLength = Math.floor(bytes.length / count);
  const longStart = count - bytes.length % count;
  const polynomial = generator(degree);
  const blocks = [];
  let offset = 0;
  for (let index = 0; index < count; index++) {
    const length = shortLength + Number(index >= longStart);
    const data = bytes.slice(offset, offset + length);
    blocks.push({ data, parity: parity(data, polynomial) });
    offset += length;
  }
  const words = [];
  for (let i = 0; i <= shortLength; i++) for (const block of blocks) if (i < block.data.length) words.push(block.data[i]);
  for (let i = 0; i < degree; i++) for (const block of blocks) words.push(block.parity[i]);
  return words;
}

function encodedWords(bytes, needsUtf8) {
  let version = 1;
  let capacity = 0;
  let lengthBits = 0;
  for (; version <= 40; version++) {
    capacity = totalWords(version) - paritySize[version] * blockCount[version];
    lengthBits = version < 10 ? 8 : 16;
    if (bytes.length < 2 ** lengthBits && bytes.length * 8 + 4 + lengthBits + (needsUtf8 ? 12 : 0) <= capacity * 8) break;
  }
  if (version > 40) throw new Error('La URL es demasiado larga para generar su código QR.');
  const bits = [];
  const append = (value, count) => { for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  if (needsUtf8) { append(7, 4); append(26, 8); }
  append(4, 4);
  append(bytes.length, lengthBits);
  for (const byte of bytes) append(byte, 8);
  append(0, Math.min(4, capacity * 8 - bits.length));
  append(0, (8 - bits.length % 8) % 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => byte * 2 + bit, 0));
  for (let pad = 0; data.length < capacity; pad++) data.push(pad % 2 ? 0x11 : 0xec);
  return { version, words: interleave(data, version) };
}

export function encodeQr(text) {
  const bytes = new TextEncoder().encode(text);
  const { version, words } = encodedWords(bytes, bytes.some(byte => byte > 127));
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => new Array(size).fill(null));
  const put = (x, y, value) => { if (x >= 0 && y >= 0 && x < size && y < size) grid[y][x] = Boolean(value); };
  const pattern = (cx, cy, radius, pixel) => {
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) {
      put(cx + x, cy + y, pixel(Math.max(Math.abs(x), Math.abs(y))));
    }
  };
  for (let i = 0; i < size; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) pattern(x, y, 4, distance => distance !== 2 && distance !== 4);
  if (version > 1) {
    const count = Math.floor(version / 7) + 2;
    const spacing = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
    const centers = [6, ...Array.from({ length: count - 1 }, (_, i) => size - 7 - (count - 2 - i) * spacing)];
    const last = centers.at(-1);
    for (const y of centers) for (const x of centers) {
      if ((x === 6 && (y === 6 || y === last)) || (x === last && y === 6)) continue;
      pattern(x, y, 2, distance => distance !== 1);
    }
  }

  // Bits de formato L con máscara 0, protegidos por BCH y la máscara de formato.
  const format = 0x77c4;
  const bit = (value, index) => (value >>> index) & 1;
  for (let i = 0; i < 6; i++) put(8, i, bit(format, i));
  put(8, 7, bit(format, 6)); put(8, 8, bit(format, 7)); put(7, 8, bit(format, 8));
  for (let i = 9; i < 15; i++) put(14 - i, 8, bit(format, i));
  for (let i = 0; i < 8; i++) put(size - 1 - i, 8, bit(format, i));
  for (let i = 8; i < 15; i++) put(8, size - 15 + i, bit(format, i));
  put(8, size - 8, true);
  if (version >= 7) {
    let remainder = version << 12;
    for (let i = 17; i >= 12; i--) if (bit(remainder, i)) remainder ^= 0x1f25 << (i - 12);
    const info = (version << 12) | remainder;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + i % 3;
      const b = Math.floor(i / 3);
      put(a, b, bit(info, i)); put(b, a, bit(info, i));
    }
  }

  let index = 0;
  let upwards = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right--;
    for (let row = 0; row < size; row++) {
      const y = upwards ? size - 1 - row : row;
      for (const x of [right, right - 1]) {
        if (grid[y][x] !== null) continue;
        const value = bit(words[index >>> 3] ?? 0, 7 - (index % 8));
        grid[y][x] = Boolean(value ^ Number((x + y) % 2 === 0));
        index++;
      }
    }
    upwards = !upwards;
  }
  return grid;
}

export function drawQr(canvas, url) {
  const grid = encodeQr(url);
  const quietZone = 4;
  const modules = grid.length + quietZone * 2;
  const scale = Math.ceil(1200 / modules);
  canvas.width = canvas.height = modules * scale;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  for (const [y, row] of grid.entries()) for (const [x, dark] of row.entries()) {
    if (dark) context.fillRect((x + quietZone) * scale, (y + quietZone) * scale, scale, scale);
  }
}
