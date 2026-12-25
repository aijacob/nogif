// Runs the same input through xterm.js (the emulator inside VS Code) so tests
// can compare nogif's screen with a reference, cell by cell.

import { createRequire } from 'node:module';
import { FLAG } from '../src/term.js';

const require = createRequire(import.meta.url);

let XTerm = null;
let Unicode11 = null;
try {
  XTerm = require('@xterm/headless').Terminal;
  Unicode11 = require('@xterm/addon-unicode11').Unicode11Addon;
  // The comparison needs the reference to process its input straight away.
  const probe = new XTerm({ cols: 4, rows: 2, allowProposedApi: true });
  if (typeof probe._core?.writeSync !== 'function') XTerm = null;
  probe.dispose();
} catch {
  XTerm = null;
}

export const hasXterm = XTerm !== null;

// xterm.js prints a note about its synchronous writer every time it is used.
function quietly(fn) {
  const { warn, log } = console;
  console.warn = () => {};
  console.log = () => {};
  try { return fn(); } finally { console.warn = warn; console.log = log; }
}

export function referenceScreen(data, cols, rows) {
  const term = new XTerm({ cols, rows, allowProposedApi: true, scrollback: 2000 });
  if (Unicode11) {
    term.loadAddon(new Unicode11());
    term.unicode.activeVersion = '11';
  }
  try {
    // The synchronous writer keeps a crash inside the reference catchable.
    quietly(() => term._core.writeSync(data));
  } catch {
    term.dispose();
    return null;
  }
  const buf = term.buffer.active;
  const lines = [];
  const cell = buf.getNullCell();
  for (let y = 0; y < rows; y++) {
    const line = buf.getLine(buf.baseY + y);
    const cells = [];
    for (let x = 0; x < cols; x++) {
      line.getCell(x, cell);
      let fg = '';
      let bg = '';
      if (cell.isFgPalette()) fg = String(cell.getFgColor());
      else if (cell.isFgRGB()) fg = '#' + cell.getFgColor().toString(16).padStart(6, '0');
      if (cell.isBgPalette()) bg = String(cell.getBgColor());
      else if (cell.isBgRGB()) bg = '#' + cell.getBgColor().toString(16).padStart(6, '0');
      let flags = 0;
      if (cell.isBold()) flags |= FLAG.BOLD;
      if (cell.isDim()) flags |= FLAG.DIM;
      if (cell.isItalic()) flags |= FLAG.ITALIC;
      if (cell.isUnderline()) flags |= FLAG.UNDERLINE;
      if (cell.isInverse()) flags |= FLAG.INVERSE;
      if (cell.isStrikethrough()) flags |= FLAG.STRIKE;
      if (cell.isInvisible()) flags |= FLAG.HIDDEN;
      cells.push({ ch: cell.getChars(), w: cell.getWidth(), fg, bg, flags });
    }
    lines.push(cells);
  }
  const out = { lines, x: Math.min(buf.cursorX, cols - 1), y: buf.cursorY, scrolled: buf.baseY, alt: buf.type === 'alternate' };
  term.dispose();
  return out;
}

/** nogif's screen in the same shape as referenceScreen. */
export function ownScreen(term) {
  const lines = [];
  for (let y = 0; y < term.rows; y++) {
    const line = term.buf[y];
    const cells = [];
    for (let x = 0; x < term.cols; x++) {
      const st = term.styles[line.st[x]];
      cells.push({ ch: line.ch[x], w: line.w[x], fg: st.fg, bg: st.bg, flags: st.flags });
    }
    lines.push(cells);
  }
  return { lines, x: term.cursorX, y: term.y, scrolled: term.scrolled, alt: term.buf !== term.main };
}

/** First difference between two screens, or null. Blank cells compare by what they would look like. */
export function diffScreens(own, ref, { styles = true } = {}) {
  if (own.x !== ref.x || own.y !== ref.y) return `cursor ${own.x},${own.y} vs ${ref.x},${ref.y}`;
  for (let y = 0; y < ref.lines.length; y++) {
    for (let x = 0; x < ref.lines[y].length; x++) {
      const a = own.lines[y][x];
      const b = ref.lines[y][x];
      const ach = a.ch === ' ' ? '' : a.ch;
      const bch = b.ch === ' ' ? '' : b.ch;
      if (ach !== bch) return `text at ${x},${y}: ${JSON.stringify(a.ch)} vs ${JSON.stringify(b.ch)}`;
      const aw = a.w;
      const bw = b.w;
      if (ach !== '' && aw !== bw) return `width at ${x},${y}: ${aw} vs ${bw}`;
      if (!styles) continue;
      if (a.bg !== b.bg) return `bg at ${x},${y}: ${a.bg} vs ${b.bg}`;
      // Foreground and text attributes only matter where something is drawn.
      const drawn = ach !== '' || (a.flags | b.flags) & (FLAG.INVERSE | FLAG.UNDERLINE | FLAG.STRIKE);
      if (drawn) {
        if (a.fg !== b.fg) return `fg at ${x},${y}: ${a.fg} vs ${b.fg}`;
        if (a.flags !== b.flags) return `flags at ${x},${y}: ${a.flags} vs ${b.flags}`;
      }
    }
  }
  return null;
}
