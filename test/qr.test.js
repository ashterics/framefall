import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { prepareZXingModule } from 'zxing-wasm/reader';
import { Encoder, LEVELS } from '../src/lib/codec.js';
import { makeQr, placeCodes } from '../src/lib/qr.js';
import { readCodes } from '../src/lib/read.js';
import { Receiver } from '../src/lib/receiver.js';
import { marksOf } from '../src/lib/sample.js';
import { prepareTransfer } from '../src/lib/secret.js';
import { randomBytes, seeded } from './helpers.js';

const wasm = await readFile(new URL(import.meta.resolve('zxing-wasm/reader/zxing_reader.wasm')));
prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(wasm).buffer } });

function isDark(codes, x, y) {
  const { size } = codes[0];
  return codes[Math.floor(y / size) * Math.sqrt(codes.length) + Math.floor(x / size)].data[Math.floor(y % size)][Math.floor(x % size)];
}

function photograph(codes, scale = 3) {
  const side = codes[0].size * Math.sqrt(codes.length) * scale;
  const pixels = new Uint8ClampedArray(side * side * 4).fill(225);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      if (isDark(codes, x / scale, y / scale)) pixels.fill(40, (y * side + x) * 4, (y * side + x) * 4 + 3);
    }
  }
  return { data: pixels, width: side, height: side, colorSpace: 'srgb' };
}

for (const [codes, level] of [1, 4].flatMap(codes => LEVELS[codes].map(level => [codes, level]))) {
  test(`a file crosses pictures of ${codes} QR codes at ${level.name}`, async () => {
    const bytes = randomBytes(8000, 1);
    const encoder = new Encoder(await prepareTransfer('a.bin', bytes, 'K7QMR4XTPH'));
    const receiver = new Receiver('K7QMR4XTPH');
    let event;
    for (let i = 0; i < 80 && event?.type !== 'done'; i++) {
      const shown = Array.from({ length: codes }, () => makeQr(encoder.frame(level.mixes), level.version));
      const read = await readCodes(photograph(shown));
      assert.deepEqual(read.map(code => Number(code.version)), Array(codes).fill(level.version));
      for (const { bytes } of read) event = (await receiver.take(bytes)) ?? event;
    }
    assert.deepEqual(event, { type: 'done', name: 'a.bin', bytes });
  });
}

function film(codes, { width, height, share, blur }, next) {
  const full = codes[0].size * Math.sqrt(codes.length);
  const scale = (Math.min(width, height) * share) / full;
  const angle = (next() - 0.5) * 0.16;
  const [cos, sin, shiftX, shiftY] = [Math.cos(angle), Math.sin(angle), next() * 4, next() * 4];
  const samples = [[-1.5, 0.134], [-0.5, 0.366], [0.5, 0.366], [1.5, 0.134]];
  const light = (x, y) => (x < 0 || y < 0 || x >= full || y >= full ? 200 : isDark(codes, x, y) ? 50 : 205);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const x = (i % width) + shiftX - width / 2;
    const y = Math.floor(i / width) + shiftY - height / 2;
    let value = 0;
    for (const [dx, a] of samples) {
      for (const [dy, b] of samples) {
        const [u, v] = [x + dx * blur, y + dy * blur];
        value += a * b * light((u * cos + v * sin) / scale + full / 2, (v * cos - u * sin) / scale + full / 2);
      }
    }
    data.fill(value + (next() - 0.5) * 20, i * 4, i * 4 + 3);
  }
  return { data, width, height, colorSpace: 'srgb' };
}

for (const [name, codes, level, camera] of [
  ['one code at the top level, upright', 1, LEVELS[1][4], { width: 960, height: 1280, share: 0.55, blur: 1 }],
  ['one code at the top level, sideways', 1, LEVELS[1][4], { width: 1280, height: 960, share: 0.55, blur: 1 }],
  ['one code in the smaller picture', 1, LEVELS[1][2], { width: 720, height: 1280, share: 0.6, blur: 1 }],
  ['one code at the slowest level, clearly out of focus', 1, LEVELS[1][0], { width: 960, height: 1280, share: 0.6, blur: 1.8 }],
  ['four codes at the top level, upright', 4, LEVELS[4][3], { width: 960, height: 1280, share: 0.9, blur: 1 }],
  ['four codes at the top level, sideways', 4, LEVELS[4][3], { width: 1280, height: 960, share: 0.9, blur: 1 }],
  ['four codes at the densest level, upright', 4, LEVELS[4].at(-1), { width: 960, height: 1280, share: 0.9, blur: 1 }],
  ['four codes in the smaller picture', 4, LEVELS[4][2], { width: 720, height: 1280, share: 0.9, blur: 1 }],
  ['four codes at the slowest level, clearly out of focus', 4, LEVELS[4][0], { width: 960, height: 1280, share: 0.9, blur: 1.8 }],
]) {
  test(`blurred pictures are read: ${name}`, async () => {
    const next = seeded(11);
    const pictures = 5;
    const length = 34 + level.mixes * 480;
    let read = 0;
    for (let i = 0; i < pictures; i++) {
      const frames = Array.from({ length: codes }, (_, j) => randomBytes(length, 100 + i * codes + j));
      const found = await readCodes(film(frames.map(frame => makeQr(frame, level.version)), camera, next));
      read += frames.filter(frame => found.some(({ bytes }) => Buffer.from(frame).equals(bytes))).length;
    }
    assert.ok(read >= pictures * codes * 0.75, `read ${read} of ${pictures * codes}`);
  });
}

test('the second look reads small codes that the first one misses', async () => {
  const next = seeded(5);
  const read = [0, 0];
  for (let i = 0; i < 4; i++) {
    const frames = Array.from({ length: 4 }, (_, j) => randomBytes(1474, 300 + i * 4 + j));
    const picture = film(frames.map(frame => makeQr(frame, 28)), { width: 960, height: 1280, share: 0.62, blur: 1 }, next);
    const found = await readCodes(picture);
    const right = found.filter(({ bytes }) => frames.some(frame => Buffer.from(frame).equals(bytes)));
    read[0] += right.filter(({ sampled }) => !sampled).length;
    read[1] += right.length;
  }
  assert.ok(read[0] <= 8 && read[1] >= 14, `first look ${read[0]}, both ${read[1]} of 16`);
});

test('the marks are where every QR version has them', () => {
  for (let version = 7; version <= 40; version++) {
    const { data } = makeQr(randomBytes(20, version), version);
    const { size, corners, small } = marksOf(version);
    assert.equal(data.length, size + 8);
    for (const { column, row, reach } of [...corners, ...small]) {
      for (let i = -reach; i <= reach; i++) {
        const dark = Math.abs(i) !== reach - 1;
        assert.equal(Boolean(data[row + 4][column + 4 + i]), dark, `version ${version}, column ${column + i}, row ${row}`);
      }
    }
  }
});

test('the codes form one centred square on wide and tall screens', () => {
  const square = (x, y, side) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => ({ x: x + i * side, y: y + j * side, side }));
  assert.deepEqual(placeCodes(1280, 700, 4), square(290, 0, 350));
  assert.deepEqual(placeCodes(390, 760, 4), square(0, 185, 195));
});

test('the pattern stays small on big screens', () => {
  assert.deepEqual(placeCodes(2560, 1240, 1), [{ x: 910, y: 250, side: 740 }]);
  assert.deepEqual(placeCodes(2560, 1240, 1, 1.5), [{ x: 725, y: 65, side: 1110 }]);
  assert.equal(placeCodes(2560, 1240, 4)[0].side, 411);
  assert.equal(placeCodes(1170, 2000, 1, 3)[0].side, 1170, 'a phone uses its whole width');
});
