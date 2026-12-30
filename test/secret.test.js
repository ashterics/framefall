import test from 'node:test';
import assert from 'node:assert/strict';
import { randomFillSync } from 'node:crypto';
import { MAX_FILE, MAX_SEALED } from '../src/lib/codec.js';
import { createCode, deriveKey, open, prepareTransfer, readCode } from '../src/lib/secret.js';
import { randomBytes } from './helpers.js';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

test('a code reads back with its camera level', () => {
  for (const level of [0, 1, 2, 3, 4]) {
    const code = createCode(level);
    assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/);
    assert.deepEqual(readCode(code), { secret: code.replaceAll('-', '').slice(0, 10), level });
  }
});

test('codes are not repeated', () => {
  assert.equal(new Set(Array.from({ length: 1000 }, () => createCode(1))).size, 1000);
});

test('typing style does not matter', () => {
  const code = Array.from({ length: 1000 }, () => createCode(2)).find(text => /0/.test(text) && /1/.test(text));
  const expected = readCode(code);
  assert.deepEqual(readCode(` ${code.toLowerCase().replaceAll('-', ' ')} `), expected);
  assert.deepEqual(readCode(code.replaceAll('0', 'o').replaceAll('1', 'l')), expected);
  assert.deepEqual(readCode(code.replaceAll('1', 'i')), expected);
});

test('every single wrong character is caught', () => {
  const code = createCode(1).replaceAll('-', '');
  for (let i = 0; i < 12; i++) {
    for (const other of ALPHABET) {
      if (other !== code[i]) assert.equal(readCode(code.slice(0, i) + other + code.slice(i + 1)), null);
    }
  }
});

test('incomplete and impossible codes are rejected', () => {
  const code = createCode(1);
  for (const text of ['', 'K7QM', createCode(5), code.slice(0, -1), `${code}0`, 'UUUU-UUUU-UUUU', '!!!!-!!!!-!!!!']) {
    assert.equal(readCode(text), null, text);
  }
});

test('a sealed file opens with the same code', async () => {
  const { secret } = readCode(createCode(1));
  for (const [name, bytes] of [['report.pdf', randomBytes(5000, 1)], ['空 café 🎞.txt', randomBytes(1, 2)], ['empty', new Uint8Array(0)]]) {
    const { sealed, salt, keyCheck } = await prepareTransfer(name, bytes, secret);
    const { key, keyCheck: expected } = await deriveKey(secret, salt);
    assert.deepEqual(keyCheck, expected);
    assert.deepEqual(await open(key, sealed), { name, bytes });
  }
});

test('the largest file with the longest name fits the size limit', async () => {
  const { sealed } = await prepareTransfer('空'.repeat(400), randomFillSync(new Uint8Array(MAX_FILE)), 'K7QMR4XTPH');
  assert.equal(sealed.length, MAX_SEALED);
});

async function sendAndOpen(bytes) {
  const { sealed, salt } = await prepareTransfer('a', bytes, 'K7QMR4XTPH');
  const { key } = await deriveKey('K7QMR4XTPH', salt);
  return { sent: sealed.length, opened: open(key, sealed) };
}

test('a file that shrinks is sent compressed and arrives unchanged', async () => {
  const bytes = new TextEncoder().encode('Framefall sends files by light. '.repeat(3000));
  const { sent, opened } = await sendAndOpen(bytes);
  assert.ok(sent < bytes.length / 10, `sent ${sent} of ${bytes.length} bytes`);
  assert.deepEqual((await opened).bytes, bytes);
});

test('a file that does not shrink is sent as it is', async () => {
  const bytes = randomBytes(5000, 6);
  const { sent, opened } = await sendAndOpen(bytes);
  assert.equal(sent, 5000 + 1 + 2 + 1 + 16);
  assert.deepEqual((await opened).bytes, bytes);
});

test('a small transfer cannot unpack into more than the size limit', async () => {
  assert.equal((await (await sendAndOpen(new Uint8Array(MAX_FILE))).opened).bytes.length, MAX_FILE);
  await assert.rejects((await sendAndOpen(new Uint8Array(MAX_FILE + 1))).opened);
});

test('another code fails the key check and cannot open the file', async () => {
  const { sealed, salt, keyCheck } = await prepareTransfer('a', randomBytes(100, 3), 'K7QMR4XTPH');
  const other = await deriveKey('K7QMR4XTPJ', salt);
  assert.notDeepEqual(other.keyCheck, keyCheck);
  await assert.rejects(open(other.key, sealed));
});

test('altered content cannot be opened', async () => {
  const { sealed, salt } = await prepareTransfer('a', randomBytes(100, 4), 'K7QMR4XTPH');
  const { key } = await deriveKey('K7QMR4XTPH', salt);
  sealed[50] ^= 1;
  await assert.rejects(open(key, sealed));
});

test('every transfer gets a new salt and new sealed bytes', async () => {
  const bytes = randomBytes(100, 5);
  const [one, two] = await Promise.all([1, 2].map(() => prepareTransfer('a', bytes, 'K7QMR4XTPH')));
  assert.notDeepEqual(one.salt, two.salt);
  assert.notDeepEqual(one.sealed, two.sealed);
});
