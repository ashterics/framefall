import test from 'node:test';
import assert from 'node:assert/strict';
import { density, filledCount, grid, grown, tiles } from '../src/lib/mosaic.js';

test('the same field comes out every time, so a repaint does not shuffle the tiles', () => {
  assert.deepEqual(tiles(14, 14), tiles(14, 14));
});

test('every tile has its own place in the filling order', () => {
  const ranks = tiles(9, 7).map(tile => tile.rank);
  assert.deepEqual(ranks.toSorted((a, b) => a - b), Array.from({ length: 63 }, (_, i) => i));
  assert.notDeepEqual(ranks, ranks.toSorted((a, b) => a - b), 'tiles fill in a scattered order');
});

test('tiles arrive with the file and the last one only at the end', () => {
  assert.equal(filledCount(200, 0), 0);
  assert.equal(filledCount(200, 0.5), 100);
  assert.equal(filledCount(200, 0.999), 199);
  assert.equal(filledCount(200, 1), 200);
});

test('tiles are nearly square and cover the whole area', () => {
  for (const [width, height] of [[390, 400], [680, 760], [264, 230], [56, 56], [1200, 40]]) {
    const { cols, rows } = grid(width, height, 200);
    const shape = width / cols / (height / rows);
    assert.ok(cols >= 1 && rows >= 1);
    assert.ok(shape > 0.75 && shape < 1.34, `${width} x ${height}: ${cols} x ${rows}`);
  }
});

test('tiles thin out only toward the chosen side', () => {
  const along = [0, 0.1, 0.2, 0.3, 1];
  const left = along.map(x => density('left', x, 0.5));
  assert.equal(left[0], 0);
  assert.equal(left.at(-1), 1);
  assert.deepEqual(left, left.toSorted((a, b) => a - b));
  assert.deepEqual(along.map(x => density('right', 1 - x, 0.5).toFixed(6)), left.map(value => value.toFixed(6)));
  assert.equal(density('bottom', 0, 0), 1);
  assert.equal(density('bottom', 0, 1), 0);
  assert.equal(density('', 0, 0), 1, 'without a side the field is complete');
});

test('blocks grow over the codes from the edges to the middle', () => {
  for (const depth of [-0.1, 0, 0.5, 1]) {
    for (const chance of [0, 0.5, 1]) assert.deepEqual([grown(0, depth, chance), grown(1, depth, chance)], [0, 1]);
  }
  assert.ok(grown(0.4, 0, 0.5) > grown(0.4, 0.3, 0.5));
  assert.equal(grown(0.4, 1, 0), 0);
});
