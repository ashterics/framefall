const BLOCK = 480;
const WORDS = BLOCK / 4;
const HEADER = 30;
const OVERHEAD = HEADER + 4;
const MAGIC = 0x46;
const VERSION = 2;

const ELIMINATION_LIMIT = 2100;

export const MAX_FILE = 10_000_000;
export const MAX_NAME_LENGTH = 255;
const MIN_SEALED = 1 + 2 + 16;
export const MAX_SEALED = MIN_SEALED + MAX_NAME_LENGTH * 3 + MAX_FILE;

const withSpeed = (codes, levels) =>
  levels.map(level => ({ ...level, bytesPerSecond: codes * level.mixes * BLOCK * level.framesPerSecond }));

/* By how many codes are on screen at once. */
export const LEVELS = {
  1: withSpeed(1, [
    { name: 'Steady', version: 22, mixes: 2, framesPerSecond: 15 },
    { name: 'Normal', version: 40, mixes: 6, framesPerSecond: 15 },
    { name: 'Quick', version: 28, mixes: 3, framesPerSecond: 60 },
    { name: 'Fast', version: 40, mixes: 6, framesPerSecond: 30 },
    { name: 'Full', version: 40, mixes: 6, framesPerSecond: 60 },
  ]),
  4: withSpeed(4, [
    { name: 'Steady', version: 15, mixes: 1, framesPerSecond: 10 },
    { name: 'Normal', version: 22, mixes: 2, framesPerSecond: 15 },
    { name: 'Quick', version: 22, mixes: 2, framesPerSecond: 30 },
    { name: 'Fast', version: 28, mixes: 3, framesPerSecond: 30 },
    { name: 'Dense', version: 33, mixes: 4, framesPerSecond: 30 },
    { name: 'Full', version: 28, mixes: 3, framesPerSecond: 45 },
    { name: 'Top', version: 33, mixes: 4, framesPerSecond: 45 },
  ]),
};

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

function xor(target, source) {
  for (let i = 0; i < WORDS; i++) target[i] ^= source[i];
}

const blockCount = length => Math.ceil(length / BLOCK);

/* Both devices must compute the same numbers. So integer steps only, and no Math.log, which may differ between browsers. */
function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ln(x) {
  const exponent = 31 - Math.clz32(x);
  return 0.693147 * (exponent + x / 2 ** exponent - 1);
}

function degreeTable(count) {
  const ripple = 0.05 * ln(count / 0.05) * Math.sqrt(count);
  const spike = Math.max(1, Math.min(count, Math.round(count / ripple)));
  const table = new Float64Array(count);
  let total = 0;
  for (let d = 1; d <= count; d++) {
    let weight = d === 1 ? 1 / count : 1 / (d * (d - 1));
    if (d < spike) weight += ripple / (d * count);
    else if (d === spike) weight += (ripple * ln(ripple / 0.05)) / count;
    table[d - 1] = weight;
    total += weight;
  }
  let running = 0;
  return table.map(weight => (running += weight / total));
}

export function chooseBlocks(number, count, table = degreeTable(count)) {
  const random = randomFrom(number);
  const target = random();
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (table[middle] < target) low = middle + 1;
    else high = middle;
  }
  const chosen = new Set();
  while (chosen.size <= low) chosen.add(Math.floor(random() * count));
  return chosen;
}

export class Encoder {
  #next = 0;

  constructor({ sealed, salt, keyCheck }) {
    this.count = blockCount(sealed.length);
    this.table = degreeTable(this.count);
    const padded = new Uint8Array(this.count * BLOCK);
    padded.set(sealed);
    crypto.getRandomValues(padded.subarray(sealed.length));
    this.words = new Uint32Array(padded.buffer);
    this.header = new Uint8Array(HEADER);
    this.header.set([MAGIC, VERSION]);
    this.header.set(salt, 2);
    new DataView(this.header.buffer).setUint32(18, sealed.length);
    this.header.set(keyCheck, 26);
  }

  frame(mixes) {
    const frame = new Uint8Array(OVERHEAD + mixes * BLOCK);
    const view = new DataView(frame.buffer);
    frame.set(this.header);
    view.setUint32(22, this.#next);
    for (let i = 0; i < mixes; i++) {
      const mix = new Uint32Array(WORDS);
      for (const block of chooseBlocks(this.#next++, this.count, this.table)) {
        xor(mix, this.words.subarray(block * WORDS, (block + 1) * WORDS));
      }
      frame.set(new Uint8Array(mix.buffer), HEADER + i * BLOCK);
    }
    view.setUint32(frame.length - 4, crc32(frame.subarray(0, -4)));
    return frame;
  }
}

export function parseFrame(bytes) {
  const count = (bytes.length - OVERHEAD) / BLOCK;
  if (![1, 2, 3, 4, 6].includes(count) || bytes[0] !== MAGIC || bytes[1] !== VERSION) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  if (view.getUint32(bytes.length - 4) !== crc32(bytes.subarray(0, -4))) return null;
  const length = view.getUint32(18);
  if (length < MIN_SEALED || length > MAX_SEALED) return null;
  return {
    salt: bytes.slice(2, 18),
    length,
    first: view.getUint32(22),
    keyCheck: bytes.slice(26, HEADER),
    mixes: Array.from({ length: count }, (_, i) => bytes.slice(HEADER + i * BLOCK, HEADER + (i + 1) * BLOCK)),
  };
}

export class Decoder {
  #seen = new Set();
  #waiting = new Set();
  #solved = 0;

  constructor(length) {
    this.length = length;
    this.count = blockCount(length);
    this.table = degreeTable(this.count);
    this.blocks = new Array(this.count);
    this.uses = Array.from({ length: this.count }, () => []);
    this.nextElimination = this.count;
  }

  get done() {
    return this.#solved === this.count;
  }

  get progress() {
    return this.done ? 1 : Math.min(0.99, this.#seen.size / (this.count * 1.08));
  }

  add(number, bytes) {
    if (this.done || this.#seen.has(number)) return;
    this.#seen.add(number);
    const data = new Uint32Array(WORDS);
    new Uint8Array(data.buffer).set(bytes);
    const missing = new Set();
    for (const block of chooseBlocks(number, this.count, this.table)) {
      if (this.blocks[block]) xor(data, this.blocks[block]);
      else missing.add(block);
    }
    if (missing.size === 1) this.#settle([...missing][0], data);
    else if (missing.size > 1) {
      const mix = { missing, data };
      this.#waiting.add(mix);
      for (const block of missing) this.uses[block].push(mix);
    }
    const unsolved = this.count - this.#solved;
    if (unsolved && unsolved <= ELIMINATION_LIMIT && this.#seen.size >= this.nextElimination) {
      this.nextElimination = this.#seen.size + Math.ceil(this.count / 100);
      this.#eliminate(unsolved);
    }
  }

  result() {
    const bytes = new Uint8Array(this.count * BLOCK);
    this.blocks.forEach((block, i) => bytes.set(new Uint8Array(block.buffer), i * BLOCK));
    return bytes.subarray(0, this.length);
  }

  #settle(block, data) {
    const queue = [[block, data]];
    while (queue.length) {
      const [solved, value] = queue.pop();
      if (this.blocks[solved]) continue;
      this.blocks[solved] = value;
      this.#solved++;
      for (const mix of this.uses[solved]) {
        if (!mix.missing.delete(solved)) continue;
        xor(mix.data, value);
        if (mix.missing.size > 1) continue;
        this.#waiting.delete(mix);
        /* Emptied, so this mix is not applied to the block it has just solved. */
        const [last] = mix.missing;
        mix.missing.clear();
        if (last !== undefined) queue.push([last, mix.data]);
      }
      this.uses[solved] = null;
    }
  }

  #eliminate(unsolved) {
    if (this.#waiting.size < unsolved) return;
    const columns = new Map();
    for (let i = 0; i < this.count; i++) if (!this.blocks[i]) columns.set(i, columns.size);
    const size = (unsolved + 31) >> 5;
    const rows = new Array(unsolved);
    let rank = 0;
    for (const mix of this.#waiting) {
      const bits = new Int32Array(size);
      const data = mix.data.slice();
      for (const block of mix.missing) bits[columns.get(block) >> 5] ^= 1 << (columns.get(block) & 31);
      for (let word = 0; word < size; word++) {
        while (bits[word]) {
          const column = word * 32 + 31 - Math.clz32(bits[word] & -bits[word]);
          const row = rows[column];
          if (!row) {
            rows[column] = { bits, data };
            rank++;
            word = size;
            break;
          }
          for (let i = word; i < size; i++) bits[i] ^= row.bits[i];
          xor(data, row.data);
        }
      }
      if (rank === unsolved) break;
    }
    if (rank < unsolved) return;
    for (let column = unsolved - 1; column >= 0; column--) {
      const { bits, data } = rows[column];
      for (let other = column + 1; other < unsolved; other++) {
        if (bits[other >> 5] & (1 << (other & 31))) xor(data, rows[other].data);
      }
    }
    for (const [block, column] of columns) this.blocks[block] = rows[column].data;
    this.#solved = this.count;
  }
}
