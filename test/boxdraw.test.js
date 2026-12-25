import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isDrawn, isIconChar, drawChar, rectsToPath } from '../src/boxdraw.js';

const CW = 8.4;
const LH = 20;
const THIN = 1.3;
const shape = (ch, ox = 0) => drawChar(ch, CW, LH, THIN, ox);
const numbers = (d) => (d.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);

test('draws every box and block character except the three diagonals', () => {
  for (let c = 0x2500; c <= 0x259f; c++) {
    const ch = String.fromCharCode(c);
    const diagonal = c >= 0x2571 && c <= 0x2573;
    assert.equal(isDrawn(ch), !diagonal, 'U+' + c.toString(16));
  }
  for (const ch of ['a', ' ', '\u2192', '\u25cf', '\u{1f600}', '\u24ff', '\u25a0']) assert.equal(isDrawn(ch), false, ch);
});

test('every shape stays inside its cell and has no broken numbers', () => {
  for (let c = 0x2500; c <= 0x259f; c++) {
    const ch = String.fromCharCode(c);
    if (!isDrawn(ch)) continue;
    const s = shape(ch);
    assert.ok(s.rects.length > 0 || s.stroke.length > 0, 'U+' + c.toString(16) + ' draws something');
    assert.ok(s.opacity > 0 && s.opacity <= 1);
    for (const [x, y, w, h] of s.rects) {
      for (const v of [x, y, w, h]) assert.ok(Number.isFinite(v), 'U+' + c.toString(16) + ' has a finite size');
      assert.ok(w > 0 && h > 0, 'U+' + c.toString(16) + ' has no empty piece');
      assert.ok(x >= -0.01 && y >= -0.01 && x + w <= CW + 0.01 && y + h <= LH + 0.01, 'U+' + c.toString(16) + ' stays inside its cell');
    }
    assert.ok(!/NaN|undefined|Infinity/.test(s.stroke + rectsToPath(s.rects, CW, LH)));
  }
});

test('straight lines reach both edges so neighbours join up', () => {
  assert.equal(rectsToPath(shape('\u2500').rects, CW, LH), 'M0 9.35h8.7v1.3H0z', 'one piece from edge to edge');
  assert.equal(rectsToPath(shape('\u2502').rects, CW, LH), 'M3.55 0h1.3v20.5H3.55z', 'one piece from top to bottom');
  const cross = shape('\u253c').rects;
  assert.ok(cross.some((r) => r[0] === 0) && cross.some((r) => Math.abs(r[0] + r[2] - CW) < 1e-9));
  assert.ok(cross.some((r) => r[1] === 0) && cross.some((r) => Math.abs(r[1] + r[3] - LH) < 1e-9));
});

test('heavy lines are thicker than light ones and double lines are two lines', () => {
  assert.ok(shape('\u2500').rects.every((r) => r[3] === THIN));
  assert.ok(shape('\u2501').rects.every((r) => r[3] === THIN * 2));
  const double = shape('\u2550').rects;
  const ys = [...new Set(double.map((r) => Math.round(r[1] * 100)))];
  assert.equal(ys.length, 2);
});

test('corners only draw the two arms they have', () => {
  const corner = shape('\u250c').rects; // down and right
  assert.ok(corner.every((r) => r[0] + r[2] > CW / 2 - THIN), 'nothing on the far left');
  assert.ok(corner.every((r) => r[1] + r[3] > LH / 2 - THIN), 'nothing at the top');
  assert.ok(corner.some((r) => Math.abs(r[0] + r[2] - CW) < 1e-9), 'reaches the right edge');
  assert.ok(corner.some((r) => Math.abs(r[1] + r[3] - LH) < 1e-9), 'reaches the bottom edge');
});

test('dashed lines are split into the right number of dashes', () => {
  assert.equal(shape('\u2504').rects.length, 3);
  assert.equal(shape('\u2508').rects.length, 4);
  assert.equal(shape('\u254c').rects.length, 2);
  assert.equal(shape('\u2506').rects.length, 3);
  assert.equal(shape('\u250b').rects.length, 4);
  assert.ok(shape('\u2505').rects[0][3] > shape('\u2504').rects[0][3], 'the heavy dash is thicker');
  assert.ok(shape('\u2506').rects.every((r) => r[2] === THIN), 'a vertical dash is as wide as a line');
});

test('blocks cover the right part of the cell', () => {
  assert.deepEqual(shape('\u2588').rects, [[0, 0, CW, LH]]);
  assert.deepEqual(shape('\u2580').rects, [[0, 0, CW, LH / 2]]);
  assert.deepEqual(shape('\u2584').rects, [[0, LH / 2, CW, LH / 2]]);
  assert.deepEqual(shape('\u258c').rects, [[0, 0, CW / 2, LH]]);
  assert.deepEqual(shape('\u2590').rects, [[CW / 2, 0, CW / 2, LH]]);
  assert.deepEqual(shape('\u2581').rects, [[0, LH * 7 / 8, CW, LH / 8]]);
  assert.deepEqual(shape('\u258f').rects, [[0, 0, CW / 8, LH]]);
  assert.deepEqual([shape('\u2591').opacity, shape('\u2592').opacity, shape('\u2593').opacity], [0.25, 0.5, 0.75]);
  assert.equal(shape('\u259a').rects.length, 2, 'two opposite quarters');
  assert.equal(shape('\u259f').rects.length, 3, 'three quarters');
});

test('the cell offset moves the whole shape', () => {
  assert.deepEqual(shape('\u2588', 84).rects, [[84, 0, CW, LH]]);
  const moved = numbers(shape('\u256d', 100).stroke);
  assert.ok(moved.filter((n, i) => i % 2 === 0).every((x) => x > 90 || x === 0 || x < LH + 1));
});

test('a run of the same character becomes one piece with no seams', () => {
  const rects = [];
  for (let i = 0; i < 10; i++) rects.push(...shape('\u2500', i * CW).rects);
  const d = rectsToPath(rects, CW, LH);
  assert.equal((d.match(/M/g) || []).length, 1, d);
  const bar = [];
  for (let i = 0; i < 5; i++) bar.push(...shape('\u2588', i * CW).rects);
  const one = rectsToPath(bar, CW, LH);
  assert.equal((one.match(/M/g) || []).length, 1, one);
  assert.equal(one, 'M0 0h42.3v20.5H0z', 'it reaches a little into the next cell and the next line');
});

test('pieces that do not touch stay separate', () => {
  const d = rectsToPath([...shape('\u2500', 0).rects, ...shape('\u2500', CW * 3).rects], CW, LH);
  assert.equal((d.match(/M/g) || []).length, 2);
  assert.equal(rectsToPath([], CW, LH), '');
});

test('prompt separators and the branch sign are drawn, other icon-font characters are flagged', () => {
  for (const ch of ['\ue0a0', '\ue0b0', '\ue0b1', '\ue0b2', '\ue0b3', '\ue0b4', '\ue0b6']) {
    assert.equal(isDrawn(ch), true);
    assert.equal(isIconChar(ch), false);
    const s = shape(ch, 16.8);
    assert.ok((s.fill || '').length + s.stroke.length > 0);
    assert.ok(!/NaN|undefined/.test((s.fill || '') + s.stroke));
  }
  for (const ch of ['\uf115', '\ue5ff', '\uf8ff', '\u{f0001}']) {
    assert.equal(isDrawn(ch), false);
    assert.equal(isIconChar(ch), true);
  }
  for (const ch of ['a', '\u2500', '\u{1f600}', '\u4e16']) assert.equal(isIconChar(ch), false);
});
