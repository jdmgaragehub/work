'use strict';
/** V2: global key bindings must be unique (input.js ACTION_KEYS + MODE_KEYS + movement keys). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { MODE_KEYS, ACTION_KEYS } = require('../src/engine/input.js');
const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyC', 'Space', 'KeyQ', 'KeyZ'];
test('no key is bound twice across modes, actions and movement', () => {
  const all = [...Object.keys(MODE_KEYS), ...Object.keys(ACTION_KEYS), ...MOVE];
  const dup = all.filter((k, i) => all.indexOf(k) !== i);
  assert.deepEqual(dup, []);
});
test('every action name is unique', () => {
  const vals = Object.values(ACTION_KEYS);
  assert.equal(new Set(vals).size, vals.length);
});
