import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { Decoder, Encoder, LEVELS, MAX_SEALED, chooseBlocks, parseFrame } from '../src/lib/codec.js';
import { randomBytes, seeded, shuffle } from './helpers.js';

const salt = randomBytes(16, 1);
const keyCheck = randomBytes(4, 2);
const encoderFor = bytes => new Encoder({ sealed: bytes, salt, keyCheck });

function edit(frame, offset, bytes) {
  const copy = frame.slice();
  copy.set(bytes, offset);
  new DataView(copy.buffer).setUint32(copy.length - 4, crc32(copy.subarray(0, -4)));
  return copy;
}

function transfer(bytes, { loss, seed }) {
  const next = seeded(seed);
  const encoder = encoderFor(bytes);
  const decoder = new Decoder(bytes.length);
  let shown = 0;
  while (!decoder.done) {
    let batch = [];
    for (let i = 0; i < 40; i++) {
      const frame = encoder.frame(1 + Math.floor(next() * 3));
      shown += (frame.length - 34) / 480;
      if (next() < loss) continue;
      batch.push(frame);
      if (next() < 0.2) batch.push(frame);
    }
    for (const frame of shuffle(batch, next)) {
      const { first, mixes } = parseFrame(frame);
      mixes.forEach((mix, i) => decoder.add(first + i, mix));
    }
    assert.ok(shown < 1000 + bytes.length / 100, 'decoder never finished');
  }
  return { result: decoder.result(), perBlock: shown / Math.ceil(bytes.length / 480) };
}

for (const [length, loss] of [[100_000, 0.3], [1_000_000, 0.1], [MAX_SEALED, 0.3]]) {
  test(`${length} bytes survive ${loss * 100}% loss, repeats, shuffling and mixed QR sizes`, () => {
    const bytes = randomBytes(length, 3);
    const { result, perBlock } = transfer(bytes, { loss, seed: 4 });
    assert.ok(Buffer.from(bytes).equals(result));
    assert.ok(perBlock < 1.25 / (1 - loss), `needed ${perBlock} mixes per block`);
  });
}

test('content shorter than one block survives', () => {
  const bytes = randomBytes(19, 5);
  assert.deepEqual(transfer(bytes, { loss: 0.5, seed: 6 }).result, bytes);
});

test('a short last block is not filled up with zeros', () => {
  const [mix] = parseFrame(encoderFor(randomBytes(19, 13)).frame(1)).mixes;
  assert.ok(mix.filter(byte => byte === 0).length < 20);
});

test('every level is faster than the one before, and its frames are accepted', () => {
  const encoder = encoderFor(randomBytes(5000, 8));
  for (const levels of Object.values(LEVELS)) {
    for (const [i, level] of levels.entries()) {
      assert.ok(!i || level.bytesPerSecond >= levels[i - 1].bytesPerSecond, level.name);
      assert.equal(parseFrame(encoder.frame(level.mixes)).mixes.length, level.mixes);
    }
  }
});

test('each level produces its own frame size', () => {
  const encoder = encoderFor(randomBytes(5000, 7));
  assert.deepEqual(LEVELS[1].map(level => encoder.frame(level.mixes).length), [994, 2914, 1474, 2914, 2914]);
  assert.deepEqual(LEVELS[4].map(level => encoder.frame(level.mixes).length), [514, 994, 994, 1474, 1954, 1474, 1954]);
});

test('mix numbers are never repeated', () => {
  const encoder = encoderFor(randomBytes(5000, 8));
  const seen = [1, 3, 2, 1].flatMap(count => {
    const { first, mixes } = parseFrame(encoder.frame(count));
    return mixes.map((_, i) => first + i);
  });
  assert.deepEqual(seen, [0, 1, 2, 3, 4, 5, 6]);
});

test('a frame carries the transfer it belongs to', () => {
  const frame = parseFrame(encoderFor(randomBytes(5000, 9)).frame(2));
  assert.deepEqual(frame.salt, salt);
  assert.deepEqual(frame.keyCheck, keyCheck);
  assert.equal(frame.length, 5000);
});

test('damaged and foreign frames are rejected', () => {
  const good = encoderFor(randomBytes(5000, 10)).frame(1);
  assert.ok(parseFrame(good));
  for (const offset of [0, 1, 5, 19, 24, 27, 100, good.length - 1]) {
    const bad = good.slice();
    bad[offset] ^= 1;
    assert.equal(parseFrame(bad), null, `changed byte ${offset}`);
  }
  assert.equal(parseFrame(good.subarray(0, -1)), null, 'truncated');
  assert.equal(parseFrame(new Uint8Array(0)), null, 'empty');
  assert.equal(parseFrame(new TextEncoder().encode('https://example.com')), null, 'ordinary QR code');
  assert.equal(parseFrame(edit(good, 0, [0x47])), null, 'other magic byte');
  assert.equal(parseFrame(edit(good, 1, [1])), null, 'other version');
});

test('impossible lengths are rejected before any memory is set aside', () => {
  const good = encoderFor(randomBytes(5000, 11)).frame(1);
  const withLength = value => {
    const field = new Uint8Array(4);
    new DataView(field.buffer).setUint32(0, value);
    return parseFrame(edit(good, 18, field));
  };
  assert.equal(withLength(0), null);
  assert.equal(withLength(17), null);
  assert.equal(withLength(MAX_SEALED + 1), null);
  assert.equal(withLength(0xffffffff), null);
  assert.equal(withLength(MAX_SEALED).length, MAX_SEALED);
});

test('progress starts at 0, never falls and ends at 1', () => {
  const bytes = randomBytes(50_000, 12);
  const encoder = encoderFor(bytes);
  const decoder = new Decoder(bytes.length);
  let last = decoder.progress;
  assert.equal(last, 0);
  for (let number = 0; !decoder.done; number++) {
    decoder.add(number, parseFrame(encoder.frame(1)).mixes[0]);
    assert.ok(decoder.progress >= last && (decoder.done || decoder.progress < 1));
    last = decoder.progress;
  }
  assert.equal(last, 1);
});

/* These lists come from a separate Python version of the algorithm. */
test('block choices match the reference values', async () => {
  const { default: reference } = await import('./blocks.json', { with: { type: 'json' } });
  for (const { number, count, blocks } of reference) {
    assert.deepEqual([...chooseBlocks(number, count)], blocks, `mix ${number} of ${count} blocks`);
  }
});
