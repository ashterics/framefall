import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/lib/codec.js';
import { cameraLevel, durationText, expectedSeconds, hintFor, levelAt, secondsBeforeSlowing, timeText, topLevel, worthReading } from '../src/lib/pace.js';

test('the camera decides the starting level', () => {
  assert.equal(cameraLevel({ framesPerSecond: 59.9, width: 960, height: 1280 }), 4, 'upright');
  assert.equal(cameraLevel({ framesPerSecond: 60, width: 1280, height: 960 }), 4, 'sideways');
  assert.equal(cameraLevel({ framesPerSecond: 60, width: 720, height: 1280 }), 2, 'upright, smaller picture');
  assert.equal(cameraLevel({ framesPerSecond: 60, width: 1280, height: 720 }), 2, 'sideways, smaller picture');
  assert.equal(cameraLevel({ framesPerSecond: 30, width: 1920, height: 1080 }), 1);
  assert.equal(cameraLevel({ framesPerSecond: 60, width: 640, height: 480 }), 0);
});

test('the best cameras get the densest codes, as often as the screen can change them', () => {
  const shown = (codes, camera, refreshRate) => LEVELS[codes][topLevel(codes, camera, refreshRate)];
  for (const [refreshRate, framesPerSecond] of [[180, 45], [119.8, 45], [60.2, 30]]) {
    const level = shown(4, 4, refreshRate);
    assert.deepEqual([level.version, level.mixes, level.framesPerSecond], [33, 4, framesPerSecond]);
  }
  assert.equal(topLevel(4, 2, 180), 2);
  assert.equal(topLevel(1, 4, 60), 4, 'phones show one code');
});

test('80% of the time goes to the top level and the rest to every slower one', () => {
  const shareOf = (top, level) => {
    let hits = 0;
    for (let i = 0; i < 1000; i++) hits += levelAt(top, (i + 0.5) / 100) === level;
    return hits / 1000;
  };
  assert.deepEqual([0, 1, 2, 3].map(level => shareOf(2, level)), [0.1, 0.1, 0.8, 0]);
  assert.deepEqual([0, 1, 2, 3].map(level => shareOf(1, level)), [0.2, 0.8, 0, 0]);
  assert.deepEqual([0, 1, 2, 3].map(level => shareOf(0, level)), [1, 0, 0, 0]);
  assert.deepEqual([0, 1, 2, 3, 4].map(level => shareOf(4, level)), [0.05, 0.05, 0.05, 0.05, 0.8]);
});

test('expected time follows size and level', () => {
  assert.deepEqual(LEVELS[4].map((_, level) => Math.round(expectedSeconds(1_000_000, 4, level))), [74, 29, 14, 9, 7, 6, 5]);
  assert.deepEqual([0, 1, 2, 3, 4].map(level => Math.round(expectedSeconds(1_000_000, 1, level))), [99, 38, 19, 18, 10]);
});

test('there is time to aim the camera before the sender slows down', () => {
  assert.ok(secondsBeforeSlowing(1000, 4, 2) >= 10);
  assert.equal(secondsBeforeSlowing(1_000_000, 4, 0) - secondsBeforeSlowing(0, 4, 0), expectedSeconds(1_000_000, 4, 0) * 1.5);
});

test('until a code is found only a few pictures are read', () => {
  const share = secondsSinceCode => {
    let read = 0;
    for (let now = 0, last = -Infinity; now < 10; now += 1 / 60) {
      if (worthReading({ secondsSinceCode, secondsSinceLook: now - last })) read++, (last = now);
    }
    return read / 600;
  };
  assert.equal(share(0.1), 1);
  assert.equal(share(2.5), 1, 'weak cameras read only the slow codes, which come every 2 seconds');
  assert.ok(share(Infinity) > 0.13 && share(Infinity) < 0.18, `${share(Infinity)}`);
});

test('times read naturally', () => {
  assert.equal(timeText(3), 'About 5 seconds');
  assert.equal(timeText(38), 'About 40 seconds');
  assert.equal(timeText(65), 'About 1 minute');
  assert.equal(timeText(290), 'About 5 minutes');
});

test('time taken is shown to the second', () => {
  assert.equal(durationText(0.4), '1 second');
  assert.equal(durationText(43.2), '43 seconds');
  assert.equal(durationText(60), '1 minute');
  assert.equal(durationText(121), '2 minutes 1 second');
});

test('hints tell the user what to do next', () => {
  const steady = { started: true, secondsSinceRead: 0.1, secondsRunning: 30, mostMixes: 4, codes: 4, cameraLevel: 4 };
  const lost = { icon: 'alert', text: 'Lost the pattern. Point the camera at it again.' };
  const closer = { icon: 'closer', text: 'Move closer until the square fills most of the picture.' };
  const none = { icon: '', text: '' };
  const aim = { icon: 'camera', text: 'Point the camera at the other screen, so that the square fills most of the picture.' };
  assert.deepEqual(hintFor(steady), none);
  assert.deepEqual(hintFor({ ...steady, started: false }), aim);
  assert.deepEqual(hintFor({ ...steady, secondsSinceRead: 3 }), lost);
  assert.deepEqual(hintFor({ ...steady, mostMixes: 1 }), closer);
  assert.deepEqual(hintFor({ ...steady, mostMixes: 3 }), closer, 'only the densest codes are missed');
  assert.deepEqual(hintFor({ ...steady, mostMixes: 1, secondsRunning: 5 }), none);
  assert.deepEqual(hintFor({ ...steady, mostMixes: 1, secondsSinceRead: 2.5 }), closer, 'small codes come only every 2 seconds');
  assert.deepEqual(hintFor({ ...steady, mostMixes: 1, secondsSinceRead: 4 }), lost);
  assert.deepEqual(hintFor({ ...steady, mostMixes: 2, cameraLevel: 2 }), none);
  assert.deepEqual(hintFor({ ...steady, codes: 1 }), closer, 'one code carries 6 mixes at the top level');
  assert.deepEqual(hintFor({ ...steady, codes: 1, mostMixes: 6 }), none);
});
