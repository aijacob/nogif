import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Terminal, FLAG } from '../src/term.js';

const screen = (data, cols = 20, rows = 5, extra = {}) => {
  const t = new Terminal({ cols, rows, ...extra });
  t.write(data);
  return t;
};
const E = '\x1b[';

test('prints text and wraps at the right edge', () => {
  const t = screen('abcdefghijKLMNOPQRSTuvw', 10, 4);
  assert.equal(t.text(), 'abcdefghij\nKLMNOPQRST\nuvw');
  assert.equal(t.y, 2);
  assert.equal(t.cursorX, 3);
});

test('the cursor waits at the edge until the next character arrives', () => {
  const t = screen('1234567890', 10, 3);
  assert.equal(t.y, 0, 'no wrap yet');
  assert.equal(t.cursorX, 9);
  t.write('\r\nnext');
  assert.equal(t.text(), '1234567890\nnext', 'a newline after a full line does not leave an empty line');
});

test('carriage return, line feed, backspace and tab', () => {
  assert.equal(screen('hello\rJ').text(), 'Jello');
  assert.equal(screen('ab\ncd').text(), 'ab\n  cd');
  assert.equal(screen('abc\b\bX').text(), 'aXc');
  assert.equal(screen('a\tb').text(), 'a       b');
  assert.equal(screen('\t\tx', 40).cursorX, 17);
});

test('moves the cursor', () => {
  const t = screen(`${E}3;5Hx${E}2Ay${E}2Bz${E}4Dw${E}1;1H1${E}5G5${E}4dD`, 20, 5);
  assert.equal(t.rowText(0), '1   5y');
  assert.equal(t.rowText(2), '   wx z');
  assert.equal(t.rowText(3), '     D');
});

test('moves stop at the edges of the screen', () => {
  const t = screen(`${E}99;99H`, 10, 4);
  assert.deepEqual([t.cursorX, t.y], [9, 3]);
  t.write(`${E}99A${E}99D`);
  assert.deepEqual([t.cursorX, t.y], [0, 0]);
});

test('erases parts of a line and of the screen', () => {
  assert.equal(screen(`hello world${E}6G${E}K`).text(), 'hello');
  assert.equal(screen(`hello world${E}6G${E}1K`).text(), '      world');
  assert.equal(screen(`hello world${E}2K`).text(), '');
  assert.equal(screen(`one\r\ntwo\r\nthree${E}2;2H${E}J`).text(), 'one\nt');
  assert.equal(screen(`one\r\ntwo\r\nthree${E}2;2H${E}1J`).text(), '\n  o\nthree');
  assert.equal(screen(`one\r\ntwo${E}2J`).text(), '');
  assert.equal(screen(`abcdef${E}3G${E}2X`).text(), 'ab  ef');
});

test('inserts and deletes characters and lines', () => {
  assert.equal(screen(`abcdef${E}3G${E}2@`).text(), 'ab  cdef');
  assert.equal(screen(`abcdef${E}3G${E}2P`).text(), 'abef');
  assert.equal(screen(`one\r\ntwo\r\nthree${E}2;1H${E}L`).text(), 'one\n\ntwo\nthree');
  assert.equal(screen(`one\r\ntwo\r\nthree${E}2;1H${E}M`).text(), 'one\nthree');
});

test('reads colours in every notation', () => {
  const cell = (data) => screen(data + 'X').rowCells(0)[0].style;
  assert.equal(cell(`${E}31m`).fg, '1');
  assert.equal(cell(`${E}97m`).fg, '15');
  assert.equal(cell(`${E}44m`).bg, '4');
  assert.equal(cell(`${E}103m`).bg, '11');
  assert.equal(cell(`${E}38;5;200m`).fg, '200');
  assert.equal(cell(`${E}48;5;17m`).bg, '17');
  assert.equal(cell(`${E}38;2;1;2;3m`).fg, '#010203');
  assert.equal(cell(`${E}48;2;255;128;0m`).bg, '#ff8000');
  assert.equal(cell(`${E}38:2::10:20:30m`).fg, '#0a141e');
  assert.equal(cell(`${E}38:5:99m`).fg, '99');
  assert.equal(cell(`${E}31m${E}39m`).fg, '');
  assert.equal(cell(`${E}41m${E}49m`).bg, '');
  assert.equal(cell(`${E}31;42m${E}0m`).fg, '');
  assert.equal(cell(`${E}31;42m${E}m`).bg, '');
});

test('reads text attributes and their off switches', () => {
  const flags = (data) => screen(data + 'X').rowCells(0)[0].style.flags;
  assert.equal(flags(`${E}1m`), FLAG.BOLD);
  assert.equal(flags(`${E}2m`), FLAG.DIM);
  assert.equal(flags(`${E}3m`), FLAG.ITALIC);
  assert.equal(flags(`${E}4m`), FLAG.UNDERLINE);
  assert.equal(flags(`${E}7m`), FLAG.INVERSE);
  assert.equal(flags(`${E}8m`), FLAG.HIDDEN);
  assert.equal(flags(`${E}9m`), FLAG.STRIKE);
  assert.equal(flags(`${E}1;3;4m`), FLAG.BOLD | FLAG.ITALIC | FLAG.UNDERLINE);
  assert.equal(flags(`${E}1;2m${E}22m`), 0);
  assert.equal(flags(`${E}3m${E}23m`), 0);
  assert.equal(flags(`${E}4m${E}24m`), 0);
  assert.equal(flags(`${E}7m${E}27m`), 0);
  assert.equal(flags(`${E}9m${E}29m`), 0);
  assert.equal(flags(`${E}4:3m`), FLAG.UNDERLINE, 'a curly underline is still an underline');
});

test('scrolls when output runs past the last line and counts the lines', () => {
  const t = screen('1\r\n2\r\n3\r\n4\r\n5\r\n6', 10, 3);
  assert.equal(t.text(), '4\n5\n6');
  assert.equal(t.scrolled, 3);
  assert.equal(t.viewShift, 3);
});

test('keeps scrolling inside a scroll region', () => {
  const t = screen(`top\r\na\r\nb\r\nbottom${E}2;3r${E}3;1H\nc`, 10, 4);
  assert.equal(t.text(), 'top\nb\nc\nbottom');
  assert.equal(t.scrolled, 0, 'a region that starts below the first line does not push lines off the top');
});

test('the full-screen view comes and goes without touching what was there', () => {
  const t = screen(`before${E}?1049h${E}HFULL SCREEN`, 20, 4);
  assert.equal(t.text(), 'FULL SCREEN');
  assert.equal(t.usedAlt, true);
  t.write(`${E}?1049l after`);
  assert.equal(t.text(), 'before after');
});

test('wide characters take two cells', () => {
  const t = screen('a\u4e16\u754cb', 10, 2);
  const cells = t.rowCells(0);
  assert.deepEqual(cells.map((c) => c.w), [1, 2, 0, 2, 0, 1]);
  assert.equal(t.cursorX, 6);
  assert.equal(t.rowText(0), 'a\u4e16\u754cb');
});

test('a wide character that does not fit moves to the next line whole', () => {
  const t = screen('abcd\u4e16', 5, 3);
  assert.equal(t.text(), 'abcd\n\u4e16');
});

test('accents join the letter before them, even when they arrive later', () => {
  const t = screen('e\u0301x');
  assert.equal(t.rowCells(0)[0].ch, 'e\u0301');
  assert.equal(t.cursorX, 2);
  const late = new Terminal({ cols: 20, rows: 2 });
  late.write('e');
  late.write('\u0301x');
  assert.equal(late.rowCells(0)[0].ch, 'e\u0301');
  assert.equal(late.cursorX, 2);
});

test('an emoji made of several joined parts is one wide cell', () => {
  const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
  const t = screen(family + '!');
  assert.equal(t.rowCells(0)[0].ch, family);
  assert.equal(t.rowCells(0)[0].w, 2);
  assert.equal(t.cursorX, 3);
});

test('emoji written as a sequence count as one wide character', () => {
  // Newer terminals and the libraries command line tools use to measure text
  // agree on this. xterm.js still counts each part on its own, which is the
  // one place nogif deliberately differs from it.
  for (const emoji of ['\u2714\ufe0f', '1\ufe0f\u20e3', '\u{1f44d}\u{1f3fd}', '\u{1f1e6}\u{1f1ea}', '\u2764\ufe0f']) {
    const t = screen(emoji + '|');
    assert.equal(t.rowCells(0)[0].ch, emoji);
    assert.equal(t.cursorX, 3, JSON.stringify(emoji));
  }
  assert.equal(screen('\u2714|').cursorX, 2, 'the plain text tick stays one cell wide');
});

test('reads the window title', () => {
  assert.equal(screen('\x1b]0;my title\x07hi').title, 'my title');
  assert.equal(screen('\x1b]2;other\x1b\\hi').title, 'other');
  assert.equal(screen('\x1b]0;my title\x07hi').text(), 'hi');
});

test('answers a program that asks where the cursor is', () => {
  const replies = [];
  screen(`ab\r\ncd${E}6n${E}5n`, 20, 5, { onReply: (s) => replies.push(s) });
  assert.deepEqual(replies, ['\x1b[2;3R', '\x1b[0n']);
});

test('hides and shows the cursor', () => {
  const t = screen(`${E}?25l`);
  assert.equal(t.cursorVisible, false);
  t.write(`${E}?25h`);
  assert.equal(t.cursorVisible, true);
});

test('draws lines with the old line-drawing character set', () => {
  assert.equal(screen('\x1b(0lqk\x1b(Blqk').text(), '\u250c\u2500\u2510lqk');
});

test('saves and restores the cursor with its colours', () => {
  const t = screen(`${E}31mab\x1b7${E}3;3H${E}32mX\x1b8Y`, 10, 4);
  assert.equal(t.rowText(0), 'abY');
  assert.equal(t.rowCells(0)[2].style.fg, '1');
});

test('a soft reset puts colours, the cursor and the scroll region back', () => {
  const t = screen(`${E}31;1m${E}?25l${E}2;3r${E}!pX`, 10, 4);
  assert.equal(t.cursorVisible, true);
  assert.equal(t.top, 0);
  assert.equal(t.bottom, 3);
  const st = t.rowCells(t.y)[t.cursorX - 1].style;
  assert.equal(st.fg, '');
  assert.equal(st.flags, 0);
});

test('rowKey is the same for rows that look the same and differs otherwise', () => {
  const t = screen(`${E}31mred${E}0m\r\n${E}31mred${E}0m\r\n${E}32mred${E}0m\r\nred`, 10, 5);
  assert.equal(t.rowKey(0), t.rowKey(1));
  assert.notEqual(t.rowKey(0), t.rowKey(2));
  assert.notEqual(t.rowKey(0), t.rowKey(3));
  assert.equal(t.rowKey(4), '', 'an empty row has an empty key');
});

test('text() drops trailing spaces and trailing empty lines', () => {
  assert.equal(screen('a   \r\n\r\nb  \r\n\r\n', 10, 6).text(), 'a\n\nb');
});

test('splitting the input anywhere gives the same screen', () => {
  const data = `${E}1;32mok${E}0m \u4e16\u754c e\u0301 \x1b]0;t\x07${E}38;2;1;2;3mrgb${E}2;4Hpos\r\n${E}?1049halt${E}?1049l\x1b(0qq\x1b(B ${E}3Ctail`;
  const whole = screen(data, 24, 4);
  for (let i = 1; i < data.length; i++) {
    const t = new Terminal({ cols: 24, rows: 4 });
    t.write(data.slice(0, i));
    t.write(data.slice(i));
    assert.equal(t.text(), whole.text(), `split at ${i}`);
    for (let y = 0; y < 4; y++) assert.equal(t.rowKey(y), whole.rowKey(y), `split at ${i}, row ${y}`);
    assert.deepEqual([t.cursorX, t.y, t.title], [whole.cursorX, whole.y, whole.title], `split at ${i}`);
  }
});

test('nonsense input never throws and never hangs', () => {
  const started = Date.now();
  const nasty = [
    `${E}99999999;99999999H`, `${E}99999999b`, `x${E}99999999b`, `${E}99999999L`, `${E}99999999M`, `${E}99999999@`,
    `${E}99999999P`, `${E}99999999S`, `${E}99999999T`, `${E}99999999X`, `${E}99999999A`, `${E}99999999C`,
    `${E}0;0r`, `${E}5;2r`, `${E}999;999r`, `${E};;;;;;;;m`, `${E}38;5m`, `${E}38;2;1m`, `${E}38m`, `${E}48;5;999m`,
    `${E}38;2;999;999;999m`, '\x1b', '\x1b[', '\x1b]', '\x1b]0;never ends', '\x1bP never ends', `${E}?`, `${E}?99999h`,
    '\x00\x01\x02\x03\x04\x05\x06\x07\x08\x0b\x0c\x0e\x0f\x7f', '\ud83d', '\udc00', 'a\ud83d', '\u0301', '\u200d\u200d',
    '\x9b31m', '\x90', '\x9d0;t\x9c', '\t'.repeat(500), '\b'.repeat(500), '\n'.repeat(5000), `${E}1;1H${E}99999999d`,
    '\x1b#8', '\x1b(', '\x1b)0', '\x1bc', `${E}?6h${E}99;99H`, `${E}4h${'x'.repeat(300)}${E}4l`,
  ];
  for (const [cols, rows] of [[1, 1], [2, 2], [20, 5], [300, 100]]) {
    const t = new Terminal({ cols, rows });
    for (const s of nasty) {
      t.write(s);
      t.write('ok');
      assert.ok(t.x >= 0 && t.x <= cols, `x in range after ${JSON.stringify(s)} at ${cols}x${rows}`);
      assert.ok(t.y >= 0 && t.y < rows, `y in range after ${JSON.stringify(s)} at ${cols}x${rows}`);
    }
    for (let y = 0; y < rows; y++) t.rowCells(y);
    t.text();
  }
  assert.ok(Date.now() - started < 4000, 'finished quickly');
});

test('random bytes never throw', () => {
  let seed = 12345;
  const rand = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
  const alphabet = ['\x1b', '[', ']', ';', '?', 'm', 'H', 'J', 'K', 'r', 'h', 'l', '0', '1', '9', 'a', ' ', '\r', '\n', '\x07', '\\', '(', '\u4e16', '\u0301', '\u{1f600}', 'P', '!', 'p', 'b', '@', 'L', 'M', ':'];
  for (let round = 0; round < 300; round++) {
    const t = new Terminal({ cols: 2 + Math.floor(rand() * 30), rows: 1 + Math.floor(rand() * 8) });
    let s = '';
    for (let i = 0; i < 200; i++) s += alphabet[Math.floor(rand() * alphabet.length)];
    t.write(s);
    t.text();
    for (let y = 0; y < t.rows; y++) { t.rowKey(y); t.rowCells(y); }
  }
});
