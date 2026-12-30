import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { Encoder } from '../src/lib/codec.js';
import { Receiver } from '../src/lib/receiver.js';
import { prepareTransfer } from '../src/lib/secret.js';
import { randomBytes } from './helpers.js';

const SECRET = 'K7QMR4XTPH';
const encoderFor = async (name, bytes, secret = SECRET) => new Encoder(await prepareTransfer(name, bytes, secret));

async function play(receiver, encoder, limit = 500) {
  const events = [];
  for (let i = 0; i < limit; i++) {
    const event = await receiver.take(encoder.frame(3));
    if (event) events.push(event);
    if (event?.type === 'done' || event?.type === 'failed') break;
  }
  return events;
}

test('a matching stream delivers the file', async () => {
  const bytes = randomBytes(20_000, 1);
  const events = await play(new Receiver(SECRET), await encoderFor('photo.jpg', bytes));
  assert.deepEqual(events.at(-1), { type: 'done', name: 'photo.jpg', bytes });
  const [first] = events;
  assert.equal(first.type, 'progress');
  assert.equal(first.mixes, 3);
  assert.ok(first.progress > 0 && first.progress < 1);
});

test('a stream with another code is reported within a few frames and never delivered', async () => {
  const events = await play(new Receiver(SECRET), await encoderFor('a', randomBytes(5000, 2), 'K7QMR4XTPJ'), 60);
  assert.ok(events.length >= 57);
  assert.ok(events.every(event => event.type === 'mismatch'));
});

test('ordinary QR codes are ignored', async () => {
  const receiver = new Receiver(SECRET);
  assert.equal(await receiver.take(new TextEncoder().encode('https://example.com')), null);
});

test('a new transfer replaces an unfinished one', async () => {
  const receiver = new Receiver(SECRET);
  await play(receiver, await encoderFor('old', randomBytes(50_000, 3)), 10);
  const bytes = randomBytes(20_000, 4);
  assert.deepEqual((await play(receiver, await encoderFor('new', bytes))).at(-1), { type: 'done', name: 'new', bytes });
});

test('stray frames from other transfers do not disturb the current one', async () => {
  const receiver = new Receiver(SECRET);
  const bytes = randomBytes(20_000, 5);
  const [wanted, stray] = [await encoderFor('wanted', bytes), await encoderFor('stray', randomBytes(20_000, 6))];
  let event;
  for (let i = 0; i < 500 && event?.type !== 'done'; i++) {
    if (i > 5) assert.equal(await receiver.take(stray.frame(1)), null);
    event = await receiver.take(wanted.frame(1));
  }
  assert.deepEqual(event, { type: 'done', name: 'wanted', bytes });
});

test('forged content is reported as failed and never delivered', async () => {
  const receiver = new Receiver(SECRET);
  const encoder = await encoderFor('a', randomBytes(20_000, 7));
  let event;
  for (let i = 0; i < 500 && event?.type !== 'failed'; i++) {
    const frame = encoder.frame(1);
    if (i === 10) {
      frame[100] ^= 1;
      new DataView(frame.buffer).setUint32(frame.length - 4, crc32(frame.subarray(0, -4)));
    }
    event = await receiver.take(frame);
    assert.notEqual(event?.type, 'done');
  }
  assert.equal(event.type, 'failed');
});
