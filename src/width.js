// How many terminal cells a piece of text takes up.
// A terminal is a grid, so every visible unit is 0, 1 or 2 cells wide.

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// East Asian Wide and Fullwidth blocks. Emoji are handled separately below.
const WIDE = [
  [0x1100, 0x115f], [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf],
  [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xa960, 0xa97f], [0xac00, 0xd7a3],
  [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe6f], [0xff01, 0xff60],
  [0xffe0, 0xffe6], [0x16fe0, 0x16fe4], [0x17000, 0x18cff], [0x1aff0, 0x1b2ff],
  [0x1f200, 0x1f2ff], [0x20000, 0x2fffd], [0x30000, 0x3fffd],
];

const ZERO = /^[\p{Mn}\p{Me}\p{Cf}\u1160-\u11ff\u200b]$/u;
const ZERO_EXCEPT = new Set([0xad, 0x600, 0x601, 0x602, 0x603, 0x604, 0x605, 0x6dd, 0x70f, 0x8e2]);
const EMOJI = /^\p{Emoji_Presentation}/u;
const PICTO = /\p{Extended_Pictographic}/u;

function isWide(cp) {
  if (cp < 0x1100) return false;
  let lo = 0;
  let hi = WIDE.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = WIDE[mid];
    if (cp < r[0]) hi = mid - 1;
    else if (cp > r[1]) lo = mid + 1;
    else return true;
  }
  return false;
}

function isZero(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x300 && cp !== 0xad) return false;
  if (ZERO_EXCEPT.has(cp)) return false;
  return ZERO.test(ch);
}

/** Width of one grapheme cluster in cells: 0, 1 or 2. */
export function graphemeWidth(g) {
  const cp = g.codePointAt(0);
  if (g.length === 1) {
    if (cp < 0x300) return 1;
    if (isZero(g)) return 0;
    if (isWide(cp)) return 2;
    return EMOJI.test(g) ? 2 : 1;
  }
  let allZero = true;
  for (const ch of g) {
    if (!isZero(ch)) { allZero = false; break; }
  }
  if (allZero) return 0;
  if (isWide(cp) || EMOJI.test(g)) return 2;
  // Text symbols turned into emoji by a variation selector, keycaps and joined sequences.
  if (g.includes('\ufe0f') && PICTO.test(g)) return 2;
  if (g.includes('\u20e3')) return 2;
  if (g.includes('\u200d') && PICTO.test(g)) return 2;
  return 1;
}

/** Split text into grapheme clusters. */
export function graphemes(text) {
  const out = [];
  for (const s of segmenter.segment(text)) out.push(s.segment);
  return out;
}

/** Width of a whole string in cells, ignoring control characters. */
export function stringWidth(text) {
  let w = 0;
  for (const g of graphemes(text)) {
    const cp = g.codePointAt(0);
    if (cp < 0x20 || cp === 0x7f) continue;
    w += graphemeWidth(g);
  }
  return w;
}
