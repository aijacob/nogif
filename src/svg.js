// Draws a timeline as one SVG file. Animated output uses only CSS keyframes
// inside the file, so it plays wherever an <img> tag is allowed, including
// GitHub READMEs, with no script and no outside requests.
//
// How the animation works: every line of the screen is a strip holding each
// thing that line ever showed, side by side. One keyframe rule per line slides
// the strip so the right piece sits in the window at the right moment.

import { FLAG } from './term.js';
import { resolveTheme, color256 } from './themes.js';
import { isDrawn, isIconChar, drawChar, rectsToPath } from './boxdraw.js';

const MONO = 'ui-monospace,SFMono-Regular,SF Mono,Menlo,Consolas,Liberation Mono,DejaVu Sans Mono,monospace';
const SANS = 'system-ui,-apple-system,Segoe UI,Helvetica,Arial,sans-serif';
const DECO = FLAG.UNDERLINE | FLAG.STRIKE;
const TEXT_FLAGS = FLAG.BOLD | FLAG.DIM | FLAG.ITALIC | FLAG.UNDERLINE | FLAG.STRIKE;

// Scripts whose letters join, stack or run right to left. They are handed to
// the browser a whole word at a time so that it can shape them properly.
const COMPLEX = /[\u0590-\u109f\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufefc]/;

const num = (v) => {
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};

export function escapeXml(s) {
  return String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const escapeAttr = (s) => escapeXml(s).replace(/"/g, '&quot;').replace(/[\n\r\t]/g, ' ');

function hash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

// 0: a letter every monospace font has, at exactly one cell wide.
// 1: part of a script the browser must shape.
// 2: anything else (symbols, emoji, wide characters), placed one by one.
function kindOf(cell) {
  const ch = cell.ch;
  if (cell.w === 2) return 2;
  const c = ch.charCodeAt(0);
  if (ch.length === 1) {
    if (c < 0x250 || (c >= 0x370 && c <= 0x52f) || (c >= 0x2010 && c <= 0x2027) || (c >= 0x2030 && c <= 0x203a)) return 0;
  }
  return COMPLEX.test(ch) ? 1 : 2;
}

/**
 * @param {object} tl  result of buildTimeline
 * @param {object} o   { theme, fontSize, padding, window, title, loop, progress, cursor, static, description, meta, stats }
 *   stats, when given, is filled in: icons is the list of icon-font characters that had to be left out.
 * @returns {string} SVG markup
 */
export function renderSvg(tl, o = {}) {
  const theme = resolveTheme(o.theme);
  const fontSize = Math.max(8, Math.min(40, Number(o.fontSize) || 14));
  const cw = Math.round(fontSize * 0.6 * 100) / 100;
  const lh = Math.round(fontSize * 1.45);
  const base = Math.round((lh / 2 + fontSize * 0.34) * 100) / 100;
  const thin = Math.max(1, Math.round((fontSize / 11) * 10) / 10);
  const pad = o.padding !== undefined && o.padding !== null && Number.isFinite(Number(o.padding)) ? Math.max(0, Math.min(200, Number(o.padding))) : Math.round(fontSize * 1.15);
  const win = ['mac', 'plain', 'none'].includes(o.window) ? o.window : 'mac';
  const title = o.title !== undefined && o.title !== null ? String(o.title) : tl.title;
  const showBar = win !== 'none';
  const barH = showBar ? Math.round(fontSize * 2.6) : 0;
  const topPad = showBar ? Math.round(pad * 0.3) : pad;
  const SW = Math.round(tl.cols * cw * 100) / 100;
  const SH = tl.rows * lh;
  const D = tl.duration;
  const isStatic = o.static !== undefined && o.static !== false && o.static !== null;
  const posterT = isStatic && typeof o.static === 'number' ? Math.max(0, Math.min(D, o.static)) : D;
  const captions = tl.captions;
  const capH = captions.length ? Math.round(fontSize * 2.7) : 0;
  const W = Math.round((SW + pad * 2) * 100) / 100;
  const H = barH + topPad + SH + pad + capH;
  const loop = o.loop !== false;
  const progress = !isStatic && o.progress !== false && loop;
  const radius = Math.round(fontSize * 0.72);
  const id = 'n' + hash([tl.cols, tl.rows, D, tl.finalText, tl.lines.length, JSON.stringify(o.theme || ''), title, fontSize].join('\u0001')).slice(0, 5);

  const used = new Set();
  const icons = new Set();
  const fills = new Set(); // which of the 16 palette colours are used as a fill
  const strokes = new Set(); // which colours are used for a stroked line
  const frames = [];
  const frameNames = new Map();
  const pct = (t) => Math.round((Math.max(0, Math.min(D, t)) / D) * 100000) / 1000;

  // One @keyframes rule per distinct list of stops. Equal rules are shared.
  const animate = (stops, prop) => {
    const list = [];
    for (const s of stops) {
      const p = pct(s.t);
      if (list.length && list[list.length - 1].p === p) list[list.length - 1].v = s.v;
      else if (!list.length || list[list.length - 1].v !== s.v) list.push({ p, v: s.v });
    }
    // Merging stops that fall on the same instant can leave two equal neighbours.
    for (let i = list.length - 1; i > 0; i--) if (list[i].v === list[i - 1].v) list.splice(i, 1);
    if (list.length < 2 || list[0].p !== 0) return null;
    const body = list.map((s) => `${s.p}%{${prop}:${s.v}}`).join('');
    let name = frameNames.get(body);
    if (!name) {
      name = 'k' + frameNames.size.toString(36);
      frameNames.set(body, name);
      frames.push(`@keyframes ${id}${name}{${body}}`);
    }
    return name;
  };

  // The entry of a time-ordered list that is in force at time t.
  const at = (list, t) => {
    let cur = null;
    for (const s of list) {
      if (s.t <= t) cur = s;
      else break;
    }
    return cur;
  };

  // ---- colours ------------------------------------------------------------

  // A colour is either one of the theme's own, which becomes a class so that
  // light and dark can differ, or a fixed value, which becomes an attribute.
  const fillOf = (token) => {
    if (token === '') return { cls: '', attr: '' };
    if (token === 'fg' || token === 'bg') { used.add(token); return { cls: token, attr: '' }; }
    if (token[0] === '#') return { cls: '', attr: token };
    const n = Number(token);
    if (n < 16) { fills.add(n); return { cls: 'f' + n, attr: '' }; }
    return { cls: '', attr: color256(n) };
  };
  const strokeOf = (token) => {
    if (token[0] === '#') return { cls: '', attr: token };
    if (token !== '' && token !== 'fg' && token !== 'bg' && Number(token) >= 16) return { cls: '', attr: color256(Number(token)) };
    const name = token === '' || token === 'fg' ? 'f' : token === 'bg' ? 'b' : token;
    strokes.add(name);
    return { cls: 'q' + name, attr: '' };
  };
  const fgToken = (st) => ((st.flags & FLAG.INVERSE) ? (st.bg || 'bg') : st.fg);
  const bgToken = (st) => ((st.flags & FLAG.INVERSE) ? (st.fg || 'fg') : st.bg);

  // ---- one row of cells ---------------------------------------------------

  const rowCache = new Map();
  const renderRow = (key) => {
    let out = rowCache.get(key);
    if (out !== undefined) return out;
    const cells = tl.cells.get(key) || [];

    // Backgrounds. Each reaches a hair into the next cell and the next line,
    // so no seam shows between two blocks of the same colour.
    let bgs = '';
    for (let i = 0; i < cells.length;) {
      const b = bgToken(cells[i].style);
      if (!b) { i++; continue; }
      let j = i + 1;
      while (j < cells.length && bgToken(cells[j].style) === b) j++;
      const f = fillOf(b);
      bgs += `<rect x="${num(i * cw)}" width="${num((j - i) * cw + 0.3)}" height="${num(lh + 0.5)}"${f.cls ? ` class="${f.cls}"` : ''}${f.attr ? ` fill="${f.attr}"` : ''}/>`;
      i = j;
    }

    let texts = '';
    const vectors = new Map();
    let run = null;
    const textAttrs = (st, extra) => {
      const f = fillOf(fgToken(st));
      const cls = [];
      if (f.cls) cls.push(f.cls);
      if (st.flags & FLAG.BOLD) { cls.push('b'); used.add('b'); }
      if (st.flags & FLAG.DIM) { cls.push('d'); used.add('d'); }
      if (st.flags & FLAG.ITALIC) { cls.push('i'); used.add('i'); }
      if ((st.flags & DECO) === DECO) { cls.push('us'); used.add('us'); }
      else if (st.flags & FLAG.UNDERLINE) { cls.push('u'); used.add('u'); }
      else if (st.flags & FLAG.STRIKE) { cls.push('s'); used.add('s'); }
      if (extra) { cls.push(extra); used.add(extra); }
      return (cls.length ? ` class="${cls.join(' ')}"` : '') + (f.attr ? ` fill="${f.attr}"` : '');
    };
    const flush = () => {
      if (!run) return;
      let text = run.text;
      let n = run.n;
      if (!run.deco) {
        // Spaces at the end draw nothing. Each one is exactly one cell.
        const trimmed = text.replace(/ +$/, '');
        n -= text.length - trimmed.length;
        text = trimmed;
      }
      if (text) {
        // textLength pins the run to its cells whatever font the reader has.
        // A lone letter is left at its natural width and a shaped script is
        // scaled as a whole, so its letters stay joined.
        let fit = '';
        if (run.kind === 1) fit = ` textLength="${num(n * cw)}" lengthAdjust="spacingAndGlyphs"`;
        else if (n > 1) fit = ` textLength="${num(n * cw)}"`;
        texts += `<text x="${num(run.x * cw)}" y="${base}"${fit}${run.attrs}>${escapeXml(text)}</text>`;
      }
      run = null;
    };

    for (let x = 0; x < cells.length; x++) {
      const c = cells[x];
      const st = c.style;
      if (c.w === 0) continue;
      if (st.flags & FLAG.HIDDEN) { flush(); continue; }
      const ch = c.ch;
      const deco = (st.flags & DECO) !== 0;
      if (ch === ' ' && !deco) {
        // One space stays inside the run. A wider gap ends it, so that what
        // comes after the gap starts exactly on its own column.
        if (run && !run.deco && !run.text.endsWith(' ')) { run.text += ' '; run.n++; } else flush();
        continue;
      }
      if (isDrawn(ch)) {
        flush();
        const token = fgToken(st);
        const dim = (st.flags & FLAG.DIM) !== 0;
        const vkey = token + '/' + dim;
        let v = vectors.get(vkey);
        if (!v) { v = { token, dim, rects: [], fill: '', stroke: '', shades: new Map() }; vectors.set(vkey, v); }
        const shape = drawChar(ch, cw, lh, thin, x * cw);
        if (shape.opacity !== 1) {
          if (!v.shades.has(shape.opacity)) v.shades.set(shape.opacity, []);
          v.shades.get(shape.opacity).push(...shape.rects);
        } else {
          v.rects.push(...shape.rects);
          v.stroke += shape.stroke;
          if (shape.fill) v.fill += shape.fill;
        }
        continue;
      }
      if (isIconChar(ch)) {
        // Only an icon font could show this one. A gap is kinder than an empty box.
        icons.add(ch);
        flush();
        continue;
      }
      const kind = kindOf(c);
      if (kind === 2) {
        // Symbols and wide characters sit in the middle of their own cells.
        flush();
        texts += `<text x="${num((x + c.w / 2) * cw)}" y="${base}"${textAttrs(st, 'm')}>${escapeXml(ch)}</text>`;
        continue;
      }
      const skey = kind + '/' + fgToken(st) + '/' + (st.flags & TEXT_FLAGS);
      if (run && run.skey === skey && run.x + run.n === x) {
        run.text += ch; run.n++;
      } else {
        flush();
        run = { x, n: 1, text: ch, skey, kind, deco, attrs: textAttrs(st) };
      }
    }
    flush();

    let shapes = '';
    for (const v of vectors.values()) {
      const f = fillOf(v.token);
      const colour = (f.cls ? ` class="${f.cls}"` : '') + (f.attr ? ` fill="${f.attr}"` : '');
      const dim = v.dim ? ' opacity=".6"' : '';
      const solid = rectsToPath(v.rects, cw, lh) + v.fill;
      if (solid) shapes += `<path${colour}${dim} d="${solid}"/>`;
      for (const [op, rects] of v.shades) shapes += `<path${colour} fill-opacity="${num(op * (v.dim ? 0.6 : 1))}" d="${rectsToPath(rects, cw, lh)}"/>`;
      if (v.stroke) {
        const q = strokeOf(v.token);
        used.add('q');
        shapes += `<path class="q${q.cls ? ' ' + q.cls : ''}"${q.attr ? ` stroke="${q.attr}"` : ''}${dim} d="${v.stroke}"/>`;
      }
    }
    out = bgs + shapes + texts;
    rowCache.set(key, out);
    return out;
  };

  // ---- lines --------------------------------------------------------------

  // Count how often each row appears so that repeated rows are stored once.
  const useCount = new Map();
  const lineSlots = [];
  for (const line of tl.lines) {
    let states = line.states.slice();
    if (!states.length) continue;
    if (states[0].t > 0) states.unshift({ t: 0, key: '' });
    if (isStatic) {
      const cur = at(states, posterT);
      states = [{ t: 0, key: cur ? cur.key : '' }];
    }
    const slots = [];
    for (const s of states) if (s.key !== '' && !slots.includes(s.key)) slots.push(s.key);
    for (const k of slots) useCount.set(k, (useCount.get(k) || 0) + 1);
    lineSlots.push({ line, states, slots });
  }

  const defs = new Map();
  const place = (key, x) => {
    const body = renderRow(key);
    if (!body) return '';
    if (useCount.get(key) > 1 && body.length > 60) {
      let d = defs.get(key);
      if (!d) { d = 'r' + defs.size.toString(36); defs.set(key, d); }
      return `<use href="#${id}${d}"${x ? ` x="${num(x)}"` : ''}/>`;
    }
    return x ? `<g transform="translate(${num(x)})">${body}</g>` : body;
  };

  let linesOut = '';
  for (const { line, states, slots } of lineSlots) {
    if (!slots.length) continue;
    const y = line.abs * lh;
    const offset = (key) => (key === '' ? SW : -slots.indexOf(key) * SW);
    const name = states.length > 1 ? animate(states.map((s) => ({ t: s.t, v: `translateX(${num(offset(s.key))}px)` })), 'transform') : null;
    const cur = at(states, posterT);
    const posterKey = cur ? cur.key : '';
    if (name) {
      let content = '';
      slots.forEach((key, k) => { content += place(key, k * SW); });
      if (!content) continue;
      used.add('a');
      const px = offset(posterKey);
      linesOut += `<g transform="translate(0,${num(y)})"><g class="a ${name}"${px ? ` transform="translate(${num(px)})"` : ''}>${content}</g></g>`;
    } else if (posterKey !== '') {
      // A line that never changes.
      const content = place(posterKey, 0);
      if (content) linesOut += `<g transform="translate(0,${num(y)})">${content}</g>`;
    }
  }

  // ---- cursor, scrolling, highlights, captions ---------------------------

  const curPos = (c) => (c.visible ? `translate(${num(c.x * cw)}px,${num(c.y * lh)}px)` : 'translate(-99px,-99px)');
  let cursorOut = '';
  if (o.cursor !== false && tl.cursor.some((c) => c.visible)) {
    const poster = at(tl.cursor, posterT) || tl.cursor[0];
    const name = isStatic ? null : animate(tl.cursor.map((c) => ({ t: c.t, v: curPos(c) })), 'transform');
    if (name || poster.visible) {
      if (name) used.add('a');
      const attr = poster.visible ? `translate(${num(poster.x * cw)},${num(poster.y * lh)})` : 'translate(-99,-99)';
      cursorOut = `<rect class="${name ? `a ${name} ` : ''}cu" width="${num(cw)}" height="${lh}" transform="${attr}"/>`;
      used.add('cu');
    }
  }

  let scrollOpen = '<g>';
  if (tl.scroll.some((s) => s.shift > 0)) {
    const cur = at(tl.scroll, posterT);
    const posterShift = cur ? cur.shift : 0;
    const name = isStatic ? null : animate(tl.scroll.map((s) => ({ t: s.t, v: `translateY(${num(-s.shift * lh)}px)` })), 'transform');
    if (name) used.add('a');
    scrollOpen = `<g${name ? ` class="a ${name}"` : ''}${posterShift ? ` transform="translate(0,${num(-posterShift * lh)})"` : ''}>`;
  }

  const span = (start, end) => {
    const stops = [{ t: 0, v: start <= 0 ? 'visible' : 'hidden' }];
    if (start > 0) stops.push({ t: start, v: 'visible' });
    if (end < D) stops.push({ t: end, v: 'hidden' });
    return stops;
  };
  const visibleAt = (start, end) => posterT >= start && (posterT < end || end >= D);

  let highlightsOut = '';
  for (const h of tl.highlights) {
    const vis = visibleAt(h.start, h.end);
    if (isStatic && !vis) continue;
    const name = isStatic ? null : animate(span(h.start, h.end), 'visibility');
    if (name) used.add('a');
    used.add('hl');
    for (const r of h.rects) {
      const hx = Math.max(0.75, r.x * cw - 3);
      const hw = Math.min(SW - 0.75, r.x * cw + r.w * cw + 3) - hx;
      highlightsOut += `<rect class="${name ? `a ${name} ` : ''}hl" x="${num(hx)}" y="${num(r.line * lh + 1)}" width="${num(hw)}" height="${lh - 2}" rx="4"${vis ? '' : ' visibility="hidden"'}/>`;
    }
  }

  let captionsOut = '';
  if (captions.length) {
    const cy = barH + topPad + SH + Math.round(pad * 0.55);
    const maxChars = Math.max(4, Math.floor((W - pad * 2) / (fontSize * 0.56)));
    const rr = Math.max(0, radius - 1);
    captionsOut += `<path class="cb" d="M1 ${num(cy)}H${num(W - 1)}V${num(H - 1 - rr)}a${rr} ${rr} 0 0 1 ${-rr} ${rr}H${num(1 + rr)}a${rr} ${rr} 0 0 1 ${-rr} ${-rr}z"/>`;
    used.add('cb');
    for (const c of captions) {
      const vis = visibleAt(c.start, c.end);
      if (isStatic && !vis) continue;
      const name = isStatic ? null : animate(span(c.start, c.end), 'visibility');
      if (name) used.add('a');
      used.add('cp');
      const chars = [...c.text];
      const text = chars.length > maxChars ? chars.slice(0, Math.max(1, maxChars - 1)).join('').trimEnd() + '\u2026' : c.text;
      captionsOut += `<text class="${name ? `a ${name} ` : ''}cp" x="${num(W / 2)}" y="${num(cy + (H - cy) / 2 + fontSize * 0.34)}"${vis ? '' : ' visibility="hidden"'}>${escapeXml(text)}</text>`;
    }
  }

  // ---- window -------------------------------------------------------------

  let chrome = `<rect class="w" x=".5" y=".5" width="${num(W - 1)}" height="${num(H - 1)}" rx="${radius}"/>`;
  if (showBar) {
    if (win === 'mac') {
      const r = Math.round(fontSize * 0.42 * 10) / 10;
      const cy = barH / 2;
      const x0 = pad + r;
      const gap = Math.round(r * 3.2 * 10) / 10;
      chrome += `<circle cx="${num(x0)}" cy="${num(cy)}" r="${r}" fill="#ff5f57"/><circle cx="${num(x0 + gap)}" cy="${num(cy)}" r="${r}" fill="#febc2e"/><circle cx="${num(x0 + gap * 2)}" cy="${num(cy)}" r="${r}" fill="#28c840"/>`;
    }
    if (title) {
      const maxChars = Math.max(8, Math.floor((W - pad * 2 - (win === 'mac' ? fontSize * 9 : 0)) / (fontSize * 0.52)));
      const chars = [...title];
      const t = chars.length > maxChars ? chars.slice(0, maxChars - 1).join('').trimEnd() + '\u2026' : title;
      chrome += `<text class="ti" x="${num(W / 2)}" y="${num(barH / 2 + fontSize * 0.32)}">${escapeXml(t)}</text>`;
      used.add('ti');
    }
  }

  let progressOut = '';
  if (progress) {
    progressOut = `<g transform="translate(${radius},${num(H - 3)})"><rect class="p" width="${num(W - radius * 2)}" height="2" rx="1" transform="scale(0,1)"/></g>`;
    used.add('p');
  }

  // ---- styles -------------------------------------------------------------

  const sel = '.' + id;
  // Every colour is written out, once per palette. CSS variables would be a
  // little shorter, but only browsers understand them, and a still image
  // should survive a trip through a converter to PNG or PDF as well.
  const paint = (t) => {
    let c = `${sel} .w{fill:${t.bg};stroke:${t.border}}${sel} .sc{fill:${t.fg}}`;
    if (used.has('fg')) c += `${sel} .fg{fill:${t.fg}}`;
    if (used.has('bg')) c += `${sel} .bg{fill:${t.bg}}`;
    for (const n of [...fills].sort((a, b) => a - b)) c += `${sel} .f${n}{fill:${t.colors[n]}}`;
    for (const name of [...strokes].sort()) c += `${sel} .q${name}{stroke:${name === 'f' ? t.fg : name === 'b' ? t.bg : t.colors[Number(name)]}}`;
    if (used.has('cu')) c += `${sel} .cu{fill:${t.fg}}`;
    if (used.has('hl')) c += `${sel} .hl{fill:${t.accent};stroke:${t.accent}}`;
    if (used.has('ti')) c += `${sel} .ti{fill:${t.dim}}`;
    if (used.has('cb')) c += `${sel} .cb,${sel} .cp{fill:${t.fg}}`;
    if (used.has('p')) c += `${sel} .p{fill:${t.accent}}`;
    return c;
  };
  let css = `${sel} text{white-space:pre}` + paint(theme.light);
  if (theme.dark) css += `@media(prefers-color-scheme:dark){${paint(theme.dark)}}`;
  if (used.has('q')) css += `${sel} .q{fill:none;stroke-width:${num(thin)}}`;
  if (used.has('b')) css += `${sel} .b{font-weight:700}`;
  if (used.has('d')) css += `${sel} .d{opacity:.6}`;
  if (used.has('i')) css += `${sel} .i{font-style:italic}`;
  if (used.has('u')) css += `${sel} .u{text-decoration:underline}`;
  if (used.has('s')) css += `${sel} .s{text-decoration:line-through}`;
  if (used.has('us')) css += `${sel} .us{text-decoration:underline line-through}`;
  if (used.has('m')) css += `${sel} .m{text-anchor:middle}`;
  if (used.has('cu')) css += `${sel} .cu{opacity:.55}`;
  if (used.has('hl')) css += `${sel} .hl{fill-opacity:.16;stroke-width:1.5}`;
  if (used.has('ti')) css += `${sel} .ti{font:${num(fontSize * 0.93)}px ${SANS};text-anchor:middle}`;
  if (used.has('cb')) css += `${sel} .cb{fill-opacity:.07}`;
  if (used.has('cp')) css += `${sel} .cp{font:600 ${num(fontSize * 1.02)}px ${SANS};text-anchor:middle}`;
  if (used.has('a')) {
    css += `${sel} .a{animation-duration:${num(D)}s;animation-timing-function:step-end;animation-iteration-count:${loop ? 'infinite' : '1'};animation-fill-mode:forwards}`;
    for (const name of frameNames.values()) css += `${sel} .${name}{animation-name:${id}${name}}`;
    css += frames.join('');
  }
  if (used.has('p')) {
    css += `${sel} .p{opacity:.7;animation:${id}p ${num(D)}s linear infinite}@keyframes ${id}p{from{transform:scaleX(0)}to{transform:scaleX(1)}}`;
  }
  if (used.has('a') || used.has('p')) css += `@media(prefers-reduced-motion:reduce){${sel} .a,${sel} .p{animation:none}}`;

  let defsOut = `<clipPath id="${id}c"><rect width="${num(SW)}" height="${SH}"/></clipPath>`;
  // A row kept here is shown through <use>, and styles reach such a copy
  // only from its own root, so the root carries the class the rules hang on.
  for (const [key, d] of defs) defsOut += `<g id="${id}${d}" class="${id}">${renderRow(key)}</g>`;

  if (o.stats) o.stats.icons = [...icons];
  // The words on screen, for people and programs that read instead of look.
  const textAt = (t) => {
    const sc = at(tl.scroll, t);
    const shift = sc ? sc.shift : 0;
    const rowsText = new Array(tl.rows).fill('');
    for (const line of tl.lines) {
      const y = line.abs - shift;
      if (y < 0 || y >= tl.rows) continue;
      const cur = at(line.states, t);
      if (cur && cur.key !== '') rowsText[y] = (tl.cells.get(cur.key) || []).map((c) => (c.w === 0 ? '' : c.ch)).join('').trimEnd();
    }
    while (rowsText.length && rowsText[rowsText.length - 1] === '') rowsText.pop();
    return rowsText.join('\n');
  };
  const label = o.description || describe(title, isStatic && posterT < D ? textAt(posterT) : tl.finalText);
  const meta = o.meta ? `<!--nogif:${toBase64(JSON.stringify(o.meta))}-->` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" class="${id}" viewBox="0 0 ${num(W)} ${num(H)}" width="${num(W)}" height="${num(H)}" role="img" aria-label="${escapeAttr(title || 'Terminal demo')}" font-family="${MONO}" font-size="${fontSize}" xml:space="preserve">` +
    `<title>${escapeXml(title || 'Terminal demo')}</title><desc>${escapeXml(label)}</desc>` +
    `<style>${css}</style><defs>${defsOut}</defs>` +
    chrome +
    `<g class="sc" transform="translate(${num(pad)},${num(barH + topPad)})" clip-path="url(#${id}c)">${scrollOpen}${cursorOut}${linesOut}${highlightsOut}</g></g>` +
    captionsOut + progressOut + meta +
    '</svg>\n';
}

function toBase64(text) {
  if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
  let bin = '';
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
}

function describe(title, text) {
  const body = text.length > 3000 ? text.slice(0, 3000) + '\u2026' : text;
  return (title ? title + '. ' : '') + 'Terminal session:\n' + body;
}
