import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromCast, toCast } from '../src/cast.js';

const V2 = [
  JSON.stringify({ version: 2, width: 100, height: 30, title: 'my session', idle_time_limit: 1.5 }),
  JSON.stringify([0.5, 'o', '$ ']),
  JSON.stringify([1.0, 'o', 'ls\r\n']),
  JSON.stringify([1.2, 'i', 'typed input is ignored']),
  JSON.stringify([9.0, 'o', 'file.txt\r\n']),
  JSON.stringify([9.5, 'm', 'a marker']),
  JSON.stringify([9.6, 'r', '120x40']),
].join('\n');

const userFacing = (re) => (e) => e.userFacing === true && re.test(e.message);

test('reads a version 2 recording', () => {
  const rec = fromCast(V2);
  assert.equal(rec.cols, 100);
  assert.equal(rec.rows, 30);
  assert.equal(rec.title, 'my session');
  assert.deepEqual(rec.events.map((e) => e.data), ['$ ', 'ls\r\n', 'file.txt\r\n']);
});

test('long silences are cut to the limit in the file, or to yours', () => {
  const rec = fromCast(V2);
  // The typed input at 1.2 s is a moment in the recording too, so the wait
  // before "file.txt" is 0.2 s plus the limit of 1.5 s.
  assert.deepEqual(rec.events.map((e) => Math.round(e.t * 100) / 100), [0.5, 1, 2.7]);
  const tighter = fromCast(V2, { maxIdle: 0.2 });
  assert.deepEqual(tighter.events.map((e) => Math.round(e.t * 100) / 100), [0.2, 0.4, 0.8]);
  assert.equal(Math.round((rec.duration - rec.events[2].t) * 10) / 10, 3.1, 'the marker and resize still move the clock, then the hold is added');
});

test('speed makes the whole thing faster', () => {
  const rec = fromCast(V2, { speed: 2 });
  assert.deepEqual(rec.events.map((e) => Math.round(e.t * 100) / 100), [0.25, 0.5, 1.35]);
});

test('markers can become captions', () => {
  const rec = fromCast(V2, { markers: true });
  assert.deepEqual(rec.events.filter((e) => e.type === 'caption').map((e) => e.text), ['a marker']);
});

test('reads a version 1 recording', () => {
  const rec = fromCast(JSON.stringify({ version: 1, width: 90, height: 20, stdout: [[0.5, 'hello'], [0.25, ' world']] }));
  assert.equal(rec.cols, 90);
  assert.deepEqual(rec.events.map((e) => [e.t, e.data]), [[0.5, 'hello'], [0.75, ' world']]);
});

test('reads a version 3 recording, where times are gaps', () => {
  const text = [
    JSON.stringify({ version: 3, term: { cols: 120, rows: 40 }, title: 'v3' }),
    '# a comment line',
    JSON.stringify([0.25, 'o', 'a']),
    JSON.stringify([0.5, 'o', 'b']),
    JSON.stringify([0.25, 'x', '0']),
  ].join('\n');
  const rec = fromCast(text);
  assert.equal(rec.cols, 120);
  assert.equal(rec.rows, 40);
  assert.deepEqual(rec.events.map((e) => [e.t, e.data]), [[0.25, 'a'], [0.75, 'b']]);
});

test('odd sizes fall back to something sensible', () => {
  const rec = fromCast(JSON.stringify({ version: 2, width: 100000, height: 0 }) + '\n' + JSON.stringify([0, 'o', 'x']));
  assert.equal(rec.cols, 300);
  assert.equal(rec.rows, 24);
});

test('broken lines in the middle are skipped', () => {
  const rec = fromCast(JSON.stringify({ version: 2, width: 80, height: 24 }) + '\n[0.1,"o","a"]\nnot json\n[0.2,"o"\n[0.3,"o","b"]\n');
  assert.deepEqual(rec.events.map((e) => e.data), ['a', 'b']);
});

test('things that are not recordings are refused with a plain message', () => {
  assert.throws(() => fromCast(''), userFacing(/empty/));
  assert.throws(() => fromCast('hello there'), userFacing(/does not look like an asciinema recording/));
  assert.throws(() => fromCast('[1,2,3]'), userFacing(/does not look like an asciinema recording/));
  assert.throws(() => fromCast(JSON.stringify({ version: 2, width: 80, height: 24 })), userFacing(/no terminal output/));
});

test('writes a recording that reads back the same', () => {
  const rec = {
    cols: 72, rows: null, captureRows: 24, title: 'round trip',
    events: [{ t: 0, type: 'o', data: '$ ' }, { t: 0.1234567, type: 'o', data: 'echo \u2714 "hi"\r\n' }, { t: 0.2, type: 'caption', text: 'note' }, { t: 0.2, type: 'highlight', pattern: 'x' }, { t: 1, type: 'o', data: '\x1b[32mhi\x1b[0m\r\n' }],
  };
  const text = toCast(rec);
  const lines = text.trim().split('\n');
  assert.deepEqual(JSON.parse(lines[0]), { version: 2, width: 72, height: 24, title: 'round trip' });
  assert.equal(lines.length, 5, 'highlights are not part of the format');
  const back = fromCast(text, { markers: true, maxIdle: 100 });
  assert.equal(back.cols, 72);
  assert.deepEqual(back.events.filter((e) => e.type === 'o').map((e) => e.data), ['$ ', 'echo \u2714 "hi"\r\n', '\x1b[32mhi\x1b[0m\r\n']);
  assert.deepEqual(back.events.map((e) => e.t), [0, 0.123, 0.2, 1]);
});
