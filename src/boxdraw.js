// Box-drawing and block characters drawn as shapes instead of font glyphs.
// Fonts leave hairline gaps between cells, which is what makes progress bars
// and table borders look broken in most terminal screenshots.

// Arms of each character from U+2500 to U+257F as left, right, up, down.
// 0 none, 1 light, 2 heavy, 3 double. "a" marks the four rounded corners
// and "x" the three diagonals, which are left to the font.
const ARMS = (
  '1100 2200 0011 0022 1100 2200 0011 0022 1100 2200 0011 0022 0101 0201 0102 0202 ' +
  '1001 2001 1002 2002 0110 0210 0120 0220 1010 2010 1020 2020 0111 0211 0121 0112 ' +
  '0122 0221 0212 0222 1011 2011 1021 1012 1022 2021 2012 2022 1101 2101 1201 2201 ' +
  '1102 2102 1202 2202 1110 2110 1210 2210 1120 2120 1220 2220 1111 2111 1211 2211 ' +
  '1121 1112 1122 2121 1221 2112 1212 2221 2212 2122 1222 2222 1100 2200 0011 0022 ' +
  '3300 0033 0301 0103 0303 3001 1003 3003 0310 0130 0330 3010 1030 3030 0311 0133 ' +
  '0333 3011 1033 3033 3301 1103 3303 3310 1130 3330 3311 1133 3333 aaaa aaaa aaaa ' +
  'aaaa xxxx xxxx xxxx 1000 0010 0100 0001 2000 0020 0200 0002 1200 0012 2100 0021'
).split(' ');

// Dashed lines: how many dashes share one cell.
const DASHES = {
  0x2504: 3, 0x2505: 3, 0x2506: 3, 0x2507: 3, 0x2508: 4, 0x2509: 4, 0x250a: 4, 0x250b: 4,
  0x254c: 2, 0x254d: 2, 0x254e: 2, 0x254f: 2,
};

const r2 = (n) => {
  const v = Math.round(n * 100) / 100;
  return Object.is(v, -0) ? '0' : String(v);
};

/** True when nogif draws this character itself. */
export function isDrawn(ch) {
  if (ch.length !== 1) return false;
  const c = ch.charCodeAt(0);
  if (c >= 0x2580 && c <= 0x259f) return true;
  if (c >= 0x2500 && c <= 0x257f) return ARMS[c - 0x2500][0] !== 'x';
  // The branch sign and the separators of "powerline" prompts. They live in a
  // private part of Unicode that only patched fonts have, so a browser would
  // show an empty box.
  return c === 0xe0a0 || (c >= 0xe0b0 && c <= 0xe0b7 && c !== 0xe0b5 && c !== 0xe0b7);
}

/**
 * True for a character that only an icon font (a "Nerd Font") can show.
 * An SVG in a README cannot bring a font along, so these cannot be drawn.
 */
export function isIconChar(ch) {
  const c = ch.codePointAt(0);
  return ((c >= 0xe000 && c <= 0xf8ff) || c >= 0xf0000) && !isDrawn(ch);
}

/**
 * Shape of one character in a cell of the given size, with the cell's left
 * edge at x = ox.
 * @returns {{ rects: number[][], stroke: string, opacity: number, fill?: string }}
 *   rects are [x, y, width, height]; stroke is path data for a line that is
 *   not straight; fill is path data for a solid shape that is not a rectangle.
 */
export function drawChar(ch, cw, lh, thin, ox = 0) {
  const c = ch.charCodeAt(0);
  if (c === 0xe0a0) return branch(cw, lh, thin, ox);
  if (c >= 0xe0b0) return powerline(c, cw, lh, ox);
  let out;
  if (c >= 0x2580) out = block(c, cw, lh);
  else {
    const arms = ARMS[c - 0x2500];
    if (DASHES[c]) out = dashed(arms, DASHES[c], cw, lh, thin);
    else out = arms[0] === 'a' ? arc(c, cw, lh, ox) : lines(arms, cw, lh, thin);
  }
  if (ox) for (const r of out.rects) r[0] += ox;
  return out;
}

/**
 * Join rectangles that touch into one, and let each reach a fraction of a
 * pixel into the next cell so that no gap can show between cells or between
 * lines when the image is scaled.
 */
export function rectsToPath(rects, cw, lh) {
  const same = (a, b) => Math.abs(a - b) < 0.005;
  // First the ones side by side (same top and height) ...
  const across = [];
  for (const r of rects.filter((q) => q[2] > 0 && q[3] > 0).sort((a, b) => a[1] - b[1] || a[3] - b[3] || a[0] - b[0])) {
    const last = across[across.length - 1];
    if (last && same(last[1], r[1]) && same(last[3], r[3]) && r[0] <= last[0] + last[2] + 0.01) {
      last[2] = Math.max(last[2], r[0] + r[2] - last[0]);
    } else across.push(r.slice());
  }
  // ... then the ones stacked on each other (same left edge and width).
  const merged = [];
  for (const r of across.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1])) {
    const last = merged[merged.length - 1];
    if (last && same(last[0], r[0]) && same(last[2], r[2]) && r[1] <= last[1] + last[3] + 0.01) {
      last[3] = Math.max(last[3], r[1] + r[3] - last[1]);
    } else merged.push(r);
  }
  merged.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  let d = '';
  for (const [x, y, w, h] of merged) {
    // Does the shape touch the right edge of its cell, or the bottom of the line?
    const cellEdge = Math.abs((x + w) / cw - Math.round((x + w) / cw)) < 0.002;
    const lineEdge = Math.abs(y + h - lh) < 0.005;
    d += `M${r2(x)} ${r2(y)}h${r2(w + (cellEdge ? 0.3 : 0))}v${r2(h + (lineEdge ? 0.5 : 0))}H${r2(x)}z`;
  }
  return d;
}

// The "branch" sign that prompts put in front of a git branch name.
function branch(cw, lh, thin, ox) {
  const x1 = ox + cw * 0.27;
  const x2 = ox + cw * 0.75;
  const top = lh * 0.3;
  const bottom = lh * 0.72;
  const fork = lh * 0.56;
  const r = Math.max(0.9, cw * 0.13);
  const dot = (x, y) => `M${r2(x - r)} ${r2(y)}a${r2(r)} ${r2(r)} 0 1 0 ${r2(r * 2)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-r * 2)} 0z`;
  return {
    rects: [],
    opacity: 1,
    stroke: `M${r2(x1)} ${r2(top)}V${r2(bottom)}M${r2(x2)} ${r2(top)}V${r2(lh * 0.4)}Q${r2(x2)} ${r2(fork)} ${r2(x1)} ${r2(fork)}`,
    fill: dot(x1, top) + dot(x1, bottom) + dot(x2, top),
  };
}

function dashed(arms, count, cw, lh, thin) {
  const heavy = arms.includes('2');
  const t = heavy ? thin * 2 : thin;
  const rects = [];
  if (arms[0] !== '0') {
    const seg = cw / count;
    for (let i = 0; i < count; i++) rects.push([seg * (i + 0.2), lh / 2 - t / 2, seg * 0.6, t]);
  } else {
    const seg = lh / count;
    for (let i = 0; i < count; i++) rects.push([cw / 2 - t / 2, seg * (i + 0.2), t, seg * 0.6]);
  }
  return { rects, stroke: '', opacity: 1 };
}

function powerline(c, cw, lh, ox) {
  const l = r2(ox);
  const r = r2(ox + cw + 0.3);
  const mid = r2(lh / 2);
  const h = r2(lh + 0.5);
  const out = { rects: [], stroke: '', opacity: 1, fill: '' };
  if (c === 0xe0b0) out.fill = `M${l} 0L${r} ${mid}L${l} ${h}z`; // solid, points right
  else if (c === 0xe0b2) out.fill = `M${r} 0L${l} ${mid}L${r} ${h}z`; // solid, points left
  else if (c === 0xe0b1) out.stroke = `M${l} 0L${r2(ox + cw)} ${mid}L${l} ${r2(lh)}`; // thin, points right
  else if (c === 0xe0b3) out.stroke = `M${r2(ox + cw)} 0L${l} ${mid}L${r2(ox + cw)} ${r2(lh)}`; // thin, points left
  else if (c === 0xe0b4) out.fill = `M${l} 0A${r2(cw)} ${mid} 0 0 1 ${l} ${h}z`; // round, bulges right
  else out.fill = `M${r} 0A${r2(cw)} ${mid} 0 0 0 ${r} ${h}z`; // U+E0B6: round, bulges left
  return out;
}

function block(c, cw, lh) {
  const part = (x, y, w, h) => [x * cw, y * lh, w * cw, h * lh];
  const full = (x, y, w, h) => ({ rects: [part(x, y, w, h)], stroke: '', opacity: 1 });
  if (c === 0x2580) return full(0, 0, 1, 0.5);
  if (c >= 0x2581 && c <= 0x2588) { const f = (c - 0x2580) / 8; return full(0, 1 - f, 1, f); }
  if (c >= 0x2589 && c <= 0x258f) { const f = (0x2590 - c) / 8; return full(0, 0, f, 1); }
  if (c === 0x2590) return full(0.5, 0, 0.5, 1);
  if (c >= 0x2591 && c <= 0x2593) return { rects: [part(0, 0, 1, 1)], stroke: '', opacity: (c - 0x2590) * 0.25 };
  if (c === 0x2594) return full(0, 0, 1, 0.125);
  if (c === 0x2595) return full(0.875, 0, 0.125, 1);
  // Quadrants as bits: upper left 1, upper right 2, lower left 4, lower right 8.
  const QUAD = [4, 8, 1, 13, 9, 7, 11, 2, 6, 14];
  const q = QUAD[c - 0x2596];
  const rects = [];
  if (q & 1) rects.push(part(0, 0, 0.5, 0.5));
  if (q & 2) rects.push(part(0.5, 0, 0.5, 0.5));
  if (q & 4) rects.push(part(0, 0.5, 0.5, 0.5));
  if (q & 8) rects.push(part(0.5, 0.5, 0.5, 0.5));
  return { rects, stroke: '', opacity: 1 };
}

function arc(c, cw, lh, ox) {
  const cx = ox + cw / 2;
  const cy = lh / 2;
  const r = Math.min(cw / 2, cy) * 0.9;
  const left = r2(ox - 0.15);
  const right = r2(ox + cw + 0.15);
  let d;
  // down and right, down and left, up and left, up and right
  if (c === 0x256d) d = `M${r2(cx)} ${r2(lh + 0.25)}V${r2(cy + r)}Q${r2(cx)} ${r2(cy)} ${r2(cx + r)} ${r2(cy)}H${right}`;
  else if (c === 0x256e) d = `M${r2(cx)} ${r2(lh + 0.25)}V${r2(cy + r)}Q${r2(cx)} ${r2(cy)} ${r2(cx - r)} ${r2(cy)}H${left}`;
  else if (c === 0x256f) d = `M${r2(cx)} 0V${r2(cy - r)}Q${r2(cx)} ${r2(cy)} ${r2(cx - r)} ${r2(cy)}H${left}`;
  else d = `M${r2(cx)} 0V${r2(cy - r)}Q${r2(cx)} ${r2(cy)} ${r2(cx + r)} ${r2(cy)}H${right}`;
  return { rects: [], stroke: d, opacity: 1 };
}

function lines(arms, cw, lh, thin) {
  const [L, R, U, D] = [Number(arms[0]), Number(arms[1]), Number(arms[2]), Number(arms[3])];
  const cx = cw / 2;
  const cy = lh / 2;
  const th = (w) => (w === 2 ? thin * 2 : thin);
  const off = thin * 1.5; // distance of each double line from the centre
  const half = thin / 2;
  const vDouble = U === 3 || D === 3;
  const hDouble = L === 3 || R === 3;
  // How far a single arm reaches past the centre so that joins are solid.
  const vReach = Math.max(L && L !== 3 ? th(L) : 0, R && R !== 3 ? th(R) : 0) / 2;
  const hReach = Math.max(U && U !== 3 ? th(U) : 0, D && D !== 3 ? th(D) : 0) / 2;
  const rects = [];

  // Horizontal arms. `side` is -1 for left, 1 for right.
  const horizontal = (w, side) => {
    if (!w) return;
    if (w !== 3) {
      const t = th(w);
      let end = cx + side * -hReach; // reach across the centre
      if (vDouble) {
        const other = side < 0 ? R : L;
        if (other && other !== 3) end = cx; // a straight single line runs through
        else if (U === 3 && D === 3) end = cx + side * (off - half); // stop at the near line
        else end = cx - side * (off + half); // a corner caps both lines
      }
      rects.push(side < 0 ? [0, cy - t / 2, end, t] : [end, cy - t / 2, cw - end, t]);
      return;
    }
    for (const s of [-1, 1]) {
      // s is -1 for the upper line, 1 for the lower one.
      const same = s < 0 ? U : D;
      const opposite = s < 0 ? D : U;
      let end;
      if (same === 3) end = cx + side * (off - half);
      else if (opposite === 3) end = cx - side * (off + half);
      else end = cx - side * hReach;
      const y = cy + s * off - half;
      rects.push(side < 0 ? [0, y, end, thin] : [end, y, cw - end, thin]);
    }
  };

  // Vertical arms. `side` is -1 for up, 1 for down.
  const vertical = (w, side) => {
    if (!w) return;
    if (w !== 3) {
      const t = th(w);
      let end = cy + side * -vReach;
      if (hDouble) {
        const other = side < 0 ? D : U;
        if (other && other !== 3) end = cy;
        else if (L === 3 && R === 3) end = cy + side * (off - half);
        else end = cy - side * (off + half);
      }
      rects.push(side < 0 ? [cx - t / 2, 0, t, end] : [cx - t / 2, end, t, lh - end]);
      return;
    }
    for (const s of [-1, 1]) {
      // s is -1 for the left line, 1 for the right one.
      const same = s < 0 ? L : R;
      const opposite = s < 0 ? R : L;
      let end;
      if (same === 3) end = cy + side * (off - half);
      else if (opposite === 3) end = cy - side * (off + half);
      else end = cy - side * vReach;
      const x = cx + s * off - half;
      rects.push(side < 0 ? [x, 0, thin, end] : [x, end, thin, lh - end]);
    }
  };

  horizontal(L, -1);
  horizontal(R, 1);
  vertical(U, -1);
  vertical(D, 1);
  return { rects, stroke: '', opacity: 1 };
}
