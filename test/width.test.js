import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stringWidth, graphemeWidth, graphemes } from '../src/width.js';

test('ordinary letters are one cell wide', () => {
  assert.equal(stringWidth('hello'), 5);
  assert.equal(stringWidth('h\u00e9llo \u03bb \u043f\u0440\u0438\u0432\u0435\u0442'), 14);
  assert.equal(stringWidth(''), 0);
});

test('Chinese, Japanese and Korean characters are two cells wide', () => {
  assert.equal(stringWidth('\u65e5\u672c\u8a9e'), 6);
  assert.equal(stringWidth('\ud55c\uae00'), 4);
  assert.equal(stringWidth('\uff21\uff22'), 4, 'fullwidth Latin letters');
  assert.equal(stringWidth('a\u4e16b'), 4);
});

test('accents and joiners take no room of their own', () => {
  assert.equal(stringWidth('e\u0301'), 1);
  assert.equal(graphemeWidth('\u0301'), 0);
  assert.equal(graphemeWidth('\u200b'), 0);
});

test('emoji are two cells wide however they are built', () => {
  assert.equal(graphemeWidth('\u{1f680}'), 2);
  assert.equal(graphemeWidth('\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'), 2);
  assert.equal(graphemeWidth('\u{1f1e6}\u{1f1ea}'), 2);
  assert.equal(graphemeWidth('\u2714\ufe0f'), 2);
  assert.equal(graphemeWidth('\u2714'), 1);
  assert.equal(graphemeWidth('1\ufe0f\u20e3'), 2);
});

test('box drawing, blocks and arrows are one cell wide', () => {
  for (const ch of ['\u2500', '\u2502', '\u2588', '\u2591', '\u2192', '\u2713', '\u25cf', '\u280b']) assert.equal(graphemeWidth(ch), 1, ch);
});

test('control characters do not count', () => {
  assert.equal(stringWidth('a\tb\nc\x07'), 3);
});

test('graphemes keeps joined characters together', () => {
  assert.deepEqual(graphemes('e\u0301\u{1f1e6}\u{1f1ea}x'), ['e\u0301', '\u{1f1e6}\u{1f1ea}', 'x']);
});
