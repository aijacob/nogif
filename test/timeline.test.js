import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTimeline, findOnScreen } from '../src/timeline.js';
import { Terminal } from '../src/term.js';

const o = (t, data) => ({ t, type: 'o', data });
const rec = (events, extra = {}) => ({ cols: 20, rows: 3, events, duration: 5, ...extra });

test('writes down what each line showed and when', () => {
  const tl = buildTimeline(rec([o(0, 'a'), o(1, 'b'), o(2, '\r\nsecond')]));
  assert.equal(tl.lines.length, 2);
  assert.deepEqual(tl.lines[0].states.map((s) => s.t), [0, 1]);
  assert.deepEqual(tl.lines[1].states.map((s) => s.t), [2]);
  assert.equal(tl.lines[1].abs, 1);
  const text = (key) => tl.cells.get(key).map((c) => c.ch).join('');
  assert.deepEqual(tl.lines[0].states.map((s) => text(s.key)), ['a', 'ab']);
  assert.equal(text(tl.lines[1].states[0].key), 'second');
  assert.equal(tl.finalText, 'ab\nsecond');
  assert.equal(tl.duration, 5);
});

test('follows the cursor', () => {
  const tl = buildTimeline(rec([o(0, 'ab'), o(1, '\r\n'), o(2, '\x1b[?25l'), o(3, '\x1b[?25hx')]));
  assert.deepEqual(tl.cursor, [
    { t: 0, x: 2, y: 0, visible: true },
    { t: 1, x: 0, y: 1, visible: true },
    { t: 2, x: 0, y: 1, visible: false },
    { t: 3, x: 1, y: 1, visible: true },
  ]);
});

test('output that arrives within one frame is one change', () => {
  const tl = buildTimeline(rec([o(1, 'a'), o(1.01, 'b'), o(1.02, 'c'), o(2, 'd')]));
  assert.deepEqual(tl.lines[0].states.map((s) => s.t), [1.02, 2]);
});

test('events are put in time order first', () => {
  const tl = buildTimeline(rec([o(2, 'b'), o(1, 'a')]));
  assert.equal(tl.finalText, 'ab');
});

test('the picture is as tall as the output when no height is given', () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => 'line ' + (i + 1)).join('\r\n');
  assert.equal(buildTimeline(rec([o(0, lines(7))], { rows: null })).rows, 7);
  assert.equal(buildTimeline(rec([o(0, 'one line')], { rows: null })).rows, 3, 'never less than three lines');
  const tall = buildTimeline(rec([o(0, lines(50))], { rows: null }));
  assert.equal(tall.rows, 30, 'and never more than the limit');
  assert.equal(tall.finalShift, 20);
  assert.equal(buildTimeline(rec([o(0, lines(50))], { rows: null }), { maxRows: 60 }).rows, 50);
  assert.equal(buildTimeline(rec([o(0, lines(50))], { rows: null }), { maxRows: 10 }).rows, 10);
  assert.equal(buildTimeline(rec([o(0, lines(7))], { rows: 12 })).rows, 12, 'a fixed height is respected');
});

test('an empty line left by a final line break is not shown', () => {
  const lines = (n) => Array.from({ length: n }, (_, i) => 'line ' + (i + 1)).join('\r\n');
  const ended = buildTimeline(rec([o(0, lines(7) + '\r\n')], { rows: null }));
  assert.equal(ended.rows, 7, 'seven lines of output make seven lines of picture');
  assert.equal(ended.finalShift, 0, 'and nothing scrolls away to make room for the empty line');
  assert.equal(ended.lines.length, 7);
  assert.equal(ended.finalText, lines(7).replace(/\r/g, ''));
  assert.equal(ended.cursor[ended.cursor.length - 1].y, 7, 'the cursor rests below the picture, out of sight');
  // A line that was written on and then wiped did matter, so it stays.
  const wiped = buildTimeline(rec([o(0, lines(7) + '\r\n'), o(1, 'working'), o(2, '\r\x1b[2K')], { rows: null }));
  assert.equal(wiped.rows, 8);
  // A prompt on the last line is content like any other.
  assert.equal(buildTimeline(rec([o(0, lines(7) + '\r\n$ ')], { rows: null })).rows, 8);
  // With a fixed height the screen behaves exactly like a real one.
  assert.equal(buildTimeline(rec([o(0, lines(7) + '\r\n')], { rows: 7 })).finalShift, 1);
});

test('a full-screen program gets the size it ran in', () => {
  const tl = buildTimeline(rec([o(0, '\x1b[?1049h\x1b[Heditor'), o(1, '\x1b[?1049l')], { rows: null, captureRows: 18 }));
  assert.equal(tl.rows, 18);
});

test('scrolling is one track of how far the view has moved', () => {
  const tl = buildTimeline(rec([o(0, '1\r\n2\r\n3'), o(1, '\r\n4'), o(2, '\r\n5\r\n6')]));
  assert.deepEqual(tl.scroll, [{ t: 0, shift: 0 }, { t: 1, shift: 1 }, { t: 2, shift: 3 }]);
  assert.deepEqual(tl.lines.map((l) => l.abs), [0, 1, 2, 3, 4, 5], 'lines are numbered from the very first one');
  assert.equal(tl.finalText, '4\n5\n6');
});

test('captions run until the next one, an empty one, or the end', () => {
  const tl = buildTimeline(rec([o(0, 'x'), { t: 1, type: 'caption', text: 'One' }, { t: 2, type: 'caption', text: 'Two' }, { t: 3, type: 'caption', text: '' }, { t: 4, type: 'caption', text: 'Three' }]));
  assert.deepEqual(tl.captions, [{ start: 1, end: 2, text: 'One' }, { start: 2, end: 3, text: 'Two' }, { start: 4, end: 5, text: 'Three' }]);
});

test('a highlight finds its text on screen', () => {
  const tl = buildTimeline(rec([o(0, 'hello world\r\n3 passed, 0 failed'), { t: 1, type: 'highlight', pattern: 'world', until: 2 }, { t: 1, type: 'highlight', pattern: '\\d+ passed', regex: true, until: 3 }]));
  assert.deepEqual(tl.highlights, [
    { start: 1, end: 2, rects: [{ line: 0, x: 6, w: 5 }] },
    { start: 1, end: 3, rects: [{ line: 1, x: 0, w: 8 }] },
  ]);
});

test('a highlight that finds nothing is reported, not drawn', () => {
  const missed = [];
  const tl = buildTimeline(rec([o(0, 'hello'), { t: 1, type: 'highlight', pattern: 'goodbye' }]), { onMissedHighlight: (p) => missed.push(p) });
  assert.deepEqual(tl.highlights, []);
  assert.deepEqual(missed, ['goodbye']);
});

test('highlights count cells, so wide characters are measured correctly', () => {
  const term = new Terminal({ cols: 30, rows: 2 });
  term.write('\u65e5\u672c\u8a9e ok \u2714 done');
  assert.deepEqual(findOnScreen(term, 'ok'), [{ line: 0, x: 7, w: 2 }]);
  assert.deepEqual(findOnScreen(term, '\u672c\u8a9e'), [{ line: 0, x: 2, w: 4 }]);
  assert.deepEqual(findOnScreen(term, /D\w+/i), [{ line: 0, x: 12, w: 4 }]);
  assert.deepEqual(findOnScreen(term, 'nope'), []);
  assert.deepEqual(findOnScreen(term, '(', { regex: true }), [], 'a broken pattern finds nothing instead of failing');
  assert.deepEqual(findOnScreen(term, '.*?', { regex: true }), []);
});

test('the title comes from the recording, or from what the program set', () => {
  assert.equal(buildTimeline(rec([o(0, '\x1b]0;from program\x07x')])).title, 'from program');
  assert.equal(buildTimeline(rec([o(0, '\x1b]0;from program\x07x')], { title: 'mine' })).title, 'mine');
});

test('sizes are kept within sane limits', () => {
  assert.equal(buildTimeline(rec([o(0, 'x')], { cols: 5 })).cols, 20);
  assert.equal(buildTimeline(rec([o(0, 'x')], { cols: 5000 })).cols, 300);
  assert.equal(buildTimeline(rec([o(0, 'x')], { rows: 5000 })).rows, 200);
  assert.ok(buildTimeline(rec([o(9, 'x')], { duration: 1 })).duration > 9, 'the length covers the last thing that happens');
  assert.deepEqual(buildTimeline(rec([])).lines, []);
});
