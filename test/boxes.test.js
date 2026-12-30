import test from 'node:test';
import assert from 'node:assert/strict';
import { fillBoxes } from '../src/lib/boxes.js';

const empty = ['', '', ''];

test('a pasted code spreads over the three boxes', () => {
  assert.deepEqual(fillBoxes(empty, 0, 'k7qm-r4xt-ph2c'), { values: ['k7qm', 'r4xt', 'ph2c'], box: 2 });
  assert.deepEqual(fillBoxes(empty, 0, ' K7QM R4XT PH2C\n').values, ['K7QM', 'R4XT', 'PH2C']);
});

test('a whole code replaces the old one from any box', () => {
  assert.deepEqual(fillBoxes(['AAAA', 'BBBB', 'CCCC'], 1, 'K7QM-R4XT-PH2C').values, ['K7QM', 'R4XT', 'PH2C']);
});

test('typing moves on when a box is full', () => {
  assert.deepEqual(fillBoxes(empty, 0, 'K7Q'), { values: ['K7Q', '', ''], box: 0 });
  assert.deepEqual(fillBoxes(empty, 0, 'K7QM'), { values: ['K7QM', '', ''], box: 1 });
  assert.deepEqual(fillBoxes(['K7QM', 'R4XT', ''], 2, 'PH2C'), { values: ['K7QM', 'R4XT', 'PH2C'], box: 2 });
});

test('one character too many goes to the next box only if that is empty', () => {
  assert.deepEqual(fillBoxes(['K7QM', '', ''], 0, 'K7QMR'), { values: ['K7QM', 'R', ''], box: 1 });
  assert.deepEqual(fillBoxes(['K7QM', 'R4XT', ''], 0, 'K7QMA').values, ['K7QM', 'R4XT', '']);
});

test('nothing is written past the last box', () => {
  assert.deepEqual(fillBoxes(['K7QM', 'R4XT', 'PH2C'], 2, 'PH2CZZ').values, ['K7QM', 'R4XT', 'PH2C']);
});
