import { LEVELS, MAX_FILE, MAX_NAME_LENGTH } from './codec.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const SECRET_LENGTH = 10;
const ROUNDS = 600_000;
/* A fixed nonce is safe only because every transfer gets a new salt. Never seal different content under an old one. */
const NONCE = new Uint8Array(12);

const subtle = globalThis.crypto?.subtle;
const encode = text => new TextEncoder().encode(text);

const checkCharacter = text =>
  ALPHABET[[...text].reduce((sum, character, i) => sum + ALPHABET.indexOf(character) * (2 * i + 1), 0) % 32];

export function createCode(level) {
  const random = crypto.getRandomValues(new Uint8Array(SECRET_LENGTH));
  const text = Array.from(random, byte => ALPHABET[byte & 31]).join('') + ALPHABET[level];
  return (text + checkCharacter(text)).match(/.{4}/g).join('-');
}

export function readCode(typed) {
  const text = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (text.length !== SECRET_LENGTH + 2 || [...text].some(character => !ALPHABET.includes(character))) return null;
  if (checkCharacter(text.slice(0, -1)) !== text.at(-1)) return null;
  const level = ALPHABET.indexOf(text[SECRET_LENGTH]);
  return level >= LEVELS[1].length ? null : { secret: text.slice(0, SECRET_LENGTH), level };
}

export async function deriveKey(secret, salt) {
  const password = await subtle.importKey('raw', encode(secret), 'PBKDF2', false, ['deriveBits']);
  const stretched = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, password, 256);
  const master = await subtle.importKey('raw', stretched, 'HKDF', false, ['deriveBits']);
  const info = encode('framefall/1');
  const bits = await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info }, master, 288);
  return {
    key: await subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']),
    keyCheck: new Uint8Array(bits, 32),
  };
}

const pass = (bytes, stream) => new Blob([bytes]).stream().pipeThrough(stream);

async function compress(bytes) {
  return new Uint8Array(await new Response(pass(bytes, new CompressionStream('deflate-raw'))).arrayBuffer());
}

/* Counts while unpacking, because a tiny transfer could otherwise unpack into gigabytes. */
async function decompress(bytes) {
  const reader = pass(bytes, new DecompressionStream('deflate-raw')).getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
    size += value.length;
    if (size > MAX_FILE) {
      reader.cancel();
      throw new RangeError('The file is larger than allowed.');
    }
    parts.push(value);
  }
}

export async function prepareTransfer(name, bytes, secret) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { key, keyCheck } = await deriveKey(secret, salt);
  const nameBytes = encode(name.slice(0, MAX_NAME_LENGTH));
  const compressed = await compress(bytes);
  const smaller = compressed.length < bytes.length;
  const body = smaller ? compressed : bytes;
  const content = new Uint8Array(3 + nameBytes.length + body.length);
  content[0] = smaller ? 1 : 0;
  new DataView(content.buffer).setUint16(1, nameBytes.length);
  content.set(nameBytes, 3);
  content.set(body, 3 + nameBytes.length);
  const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: NONCE }, key, content));
  return { sealed, salt, keyCheck };
}

export async function open(key, sealed) {
  const content = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: NONCE }, key, sealed));
  const nameEnd = 3 + new DataView(content.buffer).getUint16(1);
  const body = content.slice(nameEnd);
  return {
    name: new TextDecoder().decode(content.subarray(3, nameEnd)),
    bytes: content[0] ? await decompress(body) : body,
  };
}
