// Plays a recording through the terminal emulator and writes down, for every
// line of the screen, what it showed and when. The SVG is drawn from this.

import { Terminal } from './term.js';

const DEFAULT_ROWS = 24;

/**
 * @param {object} rec  { cols, rows, events: [{ t, type, ... }], duration, title }
 * @param {object} opts { minFrame, minRows, maxRows }
 */
export function buildTimeline(rec, opts = {}) {
  const cols = clamp(rec.cols || 80, 20, 300);
  const minFrame = opts.minFrame ?? 1 / 30;
  const events = rec.events
    .map((e, i) => ({ e, i }))
    .sort((a, b) => a.e.t - b.e.t || a.i - b.i)
    .map((x) => x.e);

  let rows = Number(rec.rows);
  // One unseen line under the picture, for the cursor to come to rest on.
  let spare = 0;
  if (!Number.isFinite(rows) || rows <= 0) {
    const fit = measureRows(events, cols, rec.captureRows || DEFAULT_ROWS, opts);
    rows = fit.rows;
    spare = fit.spare;
  }
  rows = clamp(rows, 1, 200);

  const term = new Terminal({ cols, rows: rows + spare });
  const lines = new Map();
  const cells = new Map();
  const cursor = [];
  const scroll = [];
  const captions = [];
  const highlights = [];
  let openCaption = null;
  let lastCursor = '';
  let lastShift = -1;

  const snap = (t) => {
    const shift = term.viewShift;
    for (let y = 0; y < rows; y++) {
      const key = term.rowKey(y);
      const abs = shift + y;
      let line = lines.get(abs);
      if (!line) {
        if (key === '') continue;
        line = { abs, states: [], last: '' };
        lines.set(abs, line);
      }
      if (key === line.last) continue;
      const prev = line.states[line.states.length - 1];
      if (prev && prev.t === t) prev.key = key;
      else line.states.push({ t, key });
      line.last = key;
      if (key !== '' && !cells.has(key)) cells.set(key, term.rowCells(y));
    }
    const cur = term.cursorVisible ? term.cursorX + ',' + (shift + term.y) : 'hidden';
    if (cur !== lastCursor) {
      const entry = { t, x: term.cursorX, y: shift + term.y, visible: term.cursorVisible };
      const prev = cursor[cursor.length - 1];
      if (prev && prev.t === t) cursor[cursor.length - 1] = entry;
      else cursor.push(entry);
      lastCursor = cur;
    }
    if (shift !== lastShift) {
      const prev = scroll[scroll.length - 1];
      if (prev && prev.t === t) prev.shift = shift;
      else scroll.push({ t, shift });
      lastShift = shift;
    }
  };

  snap(0);
  let i = 0;
  let lastT = 0;
  while (i < events.length) {
    const start = Math.max(0, events[i].t);
    let end = start;
    while (i < events.length && events[i].t <= start + minFrame) {
      const e = events[i++];
      end = Math.max(end, Math.max(0, e.t));
      if (e.type === 'o') {
        term.write(e.data);
      } else if (e.type === 'caption') {
        if (openCaption) { openCaption.end = end; captions.push(openCaption); openCaption = null; }
        if (e.text) openCaption = { start: end, end: Infinity, text: String(e.text) };
      } else if (e.type === 'highlight') {
        const rects = findOnScreen(term, e.pattern, e);
        if (rects.length) highlights.push({ start: end, end: e.until ?? Infinity, rects });
        else if (opts.onMissedHighlight) opts.onMissedHighlight(e.pattern);
      }
    }
    snap(end);
    lastT = end;
  }
  if (openCaption) captions.push(openCaption);

  const duration = Math.max(rec.duration || 0, lastT + 0.001);
  for (const c of captions) c.end = Math.min(c.end, duration);
  for (const h of highlights) h.end = Math.min(h.end, duration);

  return {
    cols,
    rows,
    duration,
    title: rec.title || term.title || '',
    lines: [...lines.values()].sort((a, b) => a.abs - b.abs),
    cells,
    cursor,
    scroll,
    captions: captions.filter((c) => c.end > c.start),
    highlights: highlights.filter((h) => h.end > h.start),
    finalText: term.text(),
    finalShift: term.viewShift,
  };
}

/** How many rows are needed so that nothing has to scroll, within limits. */
function measureRows(events, cols, captureRows, opts) {
  const maxRows = clamp(Number(opts.maxRows) > 0 ? opts.maxRows : 30, 2, 200);
  const minRows = clamp(Number(opts.minRows) > 0 ? opts.minRows : 3, 1, maxRows);
  const term = new Terminal({ cols, rows: maxRows });
  for (const e of events) if (e.type === 'o') term.write(e.data);
  if (term.usedAlt) return { rows: clamp(captureRows, minRows, 100), spare: 0 };
  if (term.scrolled > 0) return { rows: maxRows, spare: 0 };
  const needed = term.maxY + 1;
  // Output that ends with a line break leaves the cursor on an empty line
  // below it. If nothing was ever written on that line, the picture is
  // better without it: the line still exists, it is just not shown.
  const last = term.maxY;
  if (needed - 1 >= minRows && term.y === last && term.cursorX === 0 && term.rowKey(last) === '') {
    const again = new Terminal({ cols, rows: maxRows });
    let used = false;
    for (const e of events) {
      if (e.type !== 'o') continue;
      again.write(e.data);
      if (again.rowKey(last) !== '') { used = true; break; }
    }
    if (!used) return { rows: needed - 1, spare: 1 };
  }
  return { rows: clamp(needed, minRows, maxRows), spare: 0 };
}

/** Find text on the visible screen and return cell rectangles in absolute line numbers. */
export function findOnScreen(term, pattern, opt = {}) {
  const rects = [];
  let re;
  if (pattern instanceof RegExp) {
    re = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, '') + 'g');
  } else if (opt.regex) {
    try { re = new RegExp(pattern, String(opt.flags || '').replace(/[^imsu]/g, '') + 'g'); } catch { return rects; }
  } else {
    re = new RegExp(String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
  }
  for (let y = 0; y < term.rows; y++) {
    const line = term.buf[y];
    let text = '';
    const colAt = [];
    for (let x = 0; x < term.cols; x++) {
      if (line.w[x] === 0) continue;
      for (let k = 0; k < line.ch[x].length; k++) colAt.push(x);
      text += line.ch[x];
    }
    colAt.push(term.cols);
    re.lastIndex = 0;
    let m;
    let guard = 0;
    while ((m = re.exec(text)) !== null && guard++ < 50) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      if (m[0].trim() === '') continue;
      const x0 = colAt[m.index];
      const lastCol = colAt[m.index + m[0].length - 1];
      const x1 = lastCol + line.w[lastCol];
      rects.push({ line: term.viewShift + y, x: x0, w: Math.max(1, x1 - x0) });
    }
  }
  return rects;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Math.trunc(v)));
}
