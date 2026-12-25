// Builds random but plausible terminal input from a seed, so a failing case
// can be replayed exactly.

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['ok', 'build', 'passed', 'error:', 'src/index.js', '42', 'done', '100%', 'a', 'README.md', 'x', '[=====>   ]', 'npm', 'test'];
const WIDE = ['\u4e16', '\u754c', '\u65e5\u672c', '\ud55c\uae00', '\uff21'];
const NARROW = ['\u00e9', '\u2714', '\u2500\u2500', '\u2588\u2588', '\u00b7', '\u03bb', '\u2192'];
const COMBINING = ['e\u0301', 'a\u0308'];

export function randomOps(rand, count, opts = {}) {
  const { cols = 20, rows = 6, wide = true, regions = true, alt = true, wrapOff = !wide } = opts;
  const int = (n) => Math.floor(rand() * n);
  const pick = (arr) => arr[int(arr.length)];
  const num = (max) => (rand() < 0.2 ? '' : String(int(max + 2)));
  const ops = [];
  for (let i = 0; i < count; i++) {
    const r = rand();
    if (r < 0.3) ops.push(pick(WORDS) + (rand() < 0.6 ? ' ' : ''));
    else if (r < 0.36) ops.push('\r\n');
    else if (r < 0.39) ops.push('\n');
    else if (r < 0.42) ops.push('\r');
    else if (r < 0.44) ops.push('\b');
    else if (r < 0.46) ops.push('\t');
    else if (r < 0.52 && wide) ops.push(pick(WIDE));
    else if (r < 0.56) ops.push(pick(NARROW));
    else if (r < 0.58) ops.push(pick(COMBINING));
    else if (r < 0.66) ops.push('\x1b[' + num(rows) + pick(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'd']));
    else if (r < 0.71) ops.push('\x1b[' + num(rows) + ';' + num(cols) + pick(['H', 'f']));
    else if (r < 0.76) ops.push('\x1b[' + pick(['', '0', '1', '2']) + pick(['J', 'K']));
    else if (r < 0.8) ops.push('\x1b[' + num(6) + pick(['@', 'P', 'X', 'L', 'M', 'S', 'T']));
    else if (r < 0.9) ops.push('\x1b[' + sgr(rand, int, pick) + 'm');
    else if (r < 0.92 && regions) ops.push('\x1b[' + (1 + int(rows - 1)) + ';' + (2 + int(rows)) + 'r');
    else if (r < 0.93 && regions) ops.push('\x1b[r');
    else if (r < 0.945) ops.push(pick(['\x1b7', '\x1b8', '\x1b[s', '\x1b[u']));
    else if (r < 0.955) ops.push(pick(['\x1bD', '\x1bM', '\x1bE']));
    else if (r < 0.965 && alt) ops.push(pick(['\x1b[?1049h', '\x1b[?1049l']));
    else if (r < 0.975) ops.push(pick(wrapOff ? ['\x1b[?25l', '\x1b[?25h', '\x1b[?7l', '\x1b[?7h'] : ['\x1b[?25l', '\x1b[?25h']));
    else if (r < 0.985) ops.push('\x1b]0;title ' + int(9) + pick(['\x07', '\x1b\\']));
    else if (r < 0.992) ops.push('\x1b[' + num(4) + 'b');
    else ops.push(pick(['\x1b(0', '\x1b(B']) + 'lqqk');
  }
  return ops;
}

function sgr(rand, int, pick) {
  const parts = [];
  const n = 1 + int(3);
  for (let i = 0; i < n; i++) {
    const r = rand();
    if (r < 0.15) parts.push('0');
    else if (r < 0.4) parts.push(String(pick([1, 2, 3, 4, 7, 9, 22, 23, 24, 27, 29])));
    else if (r < 0.6) parts.push(String(30 + int(8)));
    else if (r < 0.7) parts.push(String(90 + int(8)));
    else if (r < 0.8) parts.push(String(40 + int(8)));
    else if (r < 0.85) parts.push('38;5;' + int(256));
    else if (r < 0.9) parts.push('48;5;' + int(256));
    else if (r < 0.94) parts.push('38;2;' + int(256) + ';' + int(256) + ';' + int(256));
    else if (r < 0.97) parts.push(pick(['39', '49']));
    else parts.push('38:5:' + int(256));
  }
  return parts.join(';');
}

/** Remove operations one at a time while the failure still reproduces. */
export async function shrink(ops, stillFails) {
  let cur = ops.slice();
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = cur.length - 1; i >= 0; i--) {
      const next = cur.slice(0, i).concat(cur.slice(i + 1));
      if (await stillFails(next)) { cur = next; changed = true; }
    }
  }
  return cur;
}
