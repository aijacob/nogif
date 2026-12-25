// Compares nogif's terminal with xterm.js, the emulator inside VS Code, cell
// by cell: first on hand-picked sequences, then on thousands of random ones.
// Skipped when xterm.js is not installed (it is a dev dependency only).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Terminal } from '../src/term.js';
import { hasXterm, referenceScreen, ownScreen, diffScreens } from '../support/xterm.js';
import { rng, randomOps, shrink } from '../support/fuzz.js';

const E = '\x1b[';
const skip = hasXterm ? false : 'xterm.js is not installed';

function compare(data, cols, rows) {
  const term = new Terminal({ cols, rows });
  term.write(data);
  const ref = referenceScreen(data, cols, rows);
  if (ref === null) return 'reference crashed';
  return diffScreens(ownScreen(term), ref);
}

const CASES = {
  'plain text that wraps': 'The quick brown fox jumps over the lazy dog and keeps going',
  'a full line then a newline': '12345678901234567890\r\nnext',
  'a full line then a carriage return': '12345678901234567890\rX',
  'a full line then backspace': '12345678901234567890\bX',
  'a full line then a tab': '12345678901234567890\tX',
  'a full line then an erase': `12345678901234567890${E}Kx`,
  'a full line then a cursor move': `12345678901234567890${E}2DX`,
  'colours and resets': `${E}1;31mbold red${E}22m red${E}39m plain ${E}7minverse${E}0m`,
  'background colour erase': `${E}44m${E}2J${E}Hblue${E}K${E}0m\r\nplain`,
  'erasing with a background colour set': `${E}41mabc${E}1K${E}0K\r\n${E}42m${E}2Kxyz${E}0m`,
  'scrolling with a background colour set': `${E}45m1\r\n2\r\n3\r\n4\r\n5\r\n6\r\n7\r\n8${E}0m`,
  'wide text across the right edge': `${'a'.repeat(19)}\u4e16\u754c${E}0m!`,
  'overwriting half of a wide character': `\u4e16\u754c\r a\r\n\u4e16\u754c${E}2;2Hb\r\n\u4e16\u754c${E}3;4H${E}P`,
  'inserting into wide text': `\u4e16\u754c\u4e16${E}1;2H${E}2@x`,
  'an insert that pushes half a wide character over the edge': `\tdonedone \ud55c\uae00${E}d${E}23;45m${E}2@`,
  'insert mode that pushes half a wide character over the edge': `${'a'.repeat(17)}\u4e16${E}1;3H${E}42m${E}4hX${E}4l`,
  'combining marks': 'e\u0301a\u0308o\u0302 \u0301',
  'emoji': '\u{1f680} go \u{1f389} ok \u2714 tick \u{1f600}\u{1f600}!',
  'tabs': 'a\tb\tc\td\r\n\t\tx',
  'cursor moves to every corner': `${E}1;1Ha${E}1;20Hb${E}6;1Hc${E}6;20Hd${E}3;10He`,
  'relative moves past the edges': `${E}3;3H${E}99Aa${E}99Bb${E}99Cc${E}99Dd`,
  'next and previous line': `one${E}2Etwo${E}1Fthree`,
  'insert and delete lines in the middle': `1\r\n2\r\n3\r\n4\r\n5${E}2;1H${E}2L${E}4;1H${E}M`,
  'scroll region': `1\r\n2\r\n3\r\n4\r\n5\r\n6${E}2;4r${E}4;1H\r\nA\r\nB\r\nC${E}r`,
  'scroll region with reverse index': `1\r\n2\r\n3\r\n4\r\n5\r\n6${E}2;4r${E}2;1H\x1bM\x1bMtop${E}r`,
  'scroll up and down by command': `1\r\n2\r\n3\r\n4\r\n5\r\n6${E}2S${E}H${E}1T`,
  'full-screen view': `main${E}?1049h${E}2J${E}Halt screen${E}?1049l back`,
  'save and restore': `ab\x1b7${E}5;5H${E}35mX\x1b8cd${E}s${E}3;3HY${E}uZ`,
  'restore with nothing saved': `abc${E}35m\x1b8X`,
  'repeat': `ab${E}3b|x${E}2;1H${E}3b`,
  'erase characters': `abcdefgh${E}1;3H${E}3X${E}44m${E}1;7H${E}9X`,
  'line drawing set': '\x1b(0lqqwqqk\r\nx  x  x\r\nmqqvqqj\x1b(B done',
  'titles do not print': '\x1b]0;window title\x07visible\x1b]2;another\x1b\\ text',
  'unknown sequences are swallowed': `a${E}?2004hb${E}>4;2mc\x1b=d\x1b>e${E}?1h${E}?1lf${E}1 qg`,
  'a spinner redrawn in place': `\u280b work\r\u2819 work\r\u2839 work\r${E}2K\u2714 done\r\n`,
  'a progress bar redrawn with cursor up': `a\r\n[#    ]\r\n${E}1A${E}2K[###  ]\r\n${E}1A${E}2K[#####]\r\n`,
  'newlines at the bottom of the screen': 'a\r\nb\r\nc\r\nd\r\ne\r\nf\r\ng\r\nh\r\ni',
  'autowrap off': `${E}?7l${'x'.repeat(30)}END${E}?7h\r\nnext`,
  'insert mode': `abcdef${E}1;3H${E}4hXY${E}4lZ`,
  'origin mode': `${E}3;5r${E}?6h${E}1;1Hx${E}9;1Hy${E}?6l${E}1;1Hz`,
  'soft reset': `${E}31;1m${E}3;5r${E}?25l${E}!pafter`,
  'full reset': `${E}31mred\r\nmore${E}3;5r\x1bcfresh`,
  'index and next line': 'a\x1bDb\x1bEc\x1bMd',
  'backspace across a wrap': `${'x'.repeat(20)}y\b\b\bZ`,
};

test('matches xterm.js on hand-picked sequences', { skip }, () => {
  for (const [name, data] of Object.entries(CASES)) {
    for (const [cols, rows] of [[20, 6], [12, 4], [80, 24]]) {
      const diff = compare(data, cols, rows);
      if (diff === 'reference crashed') continue;
      assert.equal(diff, null, `${name} at ${cols}x${rows}: ${diff}`);
    }
  }
});

async function fuzz(seeds, length, opts) {
  let compared = 0;
  for (const seed of seeds) {
    const ops = randomOps(rng(seed), length, opts);
    const diff = compare(ops.join(''), opts.cols, opts.rows);
    if (diff === 'reference crashed') continue;
    compared++;
    if (diff) {
      const small = await shrink(ops, async (o) => {
        const d = compare(o.join(''), opts.cols, opts.rows);
        return d !== null && d !== 'reference crashed';
      });
      assert.fail(`seed ${seed}: ${compare(small.join(''), opts.cols, opts.rows)}\nsmallest input that shows it: ${JSON.stringify(small.join(''))}`);
    }
  }
  return compared;
}

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
// NOGIF_FUZZ=20000 node --test test/term-reference.test.js runs a much longer hunt.
const N = Math.max(50, Number(process.env.NOGIF_FUZZ) || 1000);

test(`matches xterm.js on ${N} random inputs on a small screen`, { skip }, async () => {
  const compared = await fuzz(range(1, N), 60, { cols: 20, rows: 6 });
  assert.ok(compared > N * 0.9, 'nearly every input could be compared');
});

test(`matches xterm.js on ${N} random inputs with line wrapping switched on and off`, { skip }, async () => {
  const compared = await fuzz(range(1, N), 60, { cols: 20, rows: 6, wide: false });
  assert.ok(compared > N * 0.9);
});

test('matches xterm.js on random inputs on a normal and on a tiny screen', { skip }, async () => {
  const n = Math.max(40, Math.round(N / 4));
  assert.ok(await fuzz(range(1, n), 200, { cols: 80, rows: 24 }) > n * 0.9);
  assert.ok(await fuzz(range(1, n), 120, { cols: 7, rows: 3 }) > n * 0.8);
});
