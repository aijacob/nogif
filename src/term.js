// A small terminal emulator. It reads the same stream of text and escape codes
// a real terminal reads and keeps a grid of cells, so nogif can draw exactly
// what the terminal would have shown at any moment.

import { graphemes, graphemeWidth } from './width.js';

export const FLAG = { BOLD: 1, DIM: 2, ITALIC: 4, UNDERLINE: 8, INVERSE: 16, STRIKE: 32, HIDDEN: 64 };

const DEC_GRAPHICS = '\u25c6\u2592\u2409\u240c\u240d\u240a\u00b0\u00b1\u2424\u240b\u2518\u2510\u250c\u2514\u253c\u23ba\u23bb\u2500\u23bc\u23bd\u251c\u2524\u2534\u252c\u2502\u2264\u2265\u03c0\u2260\u00a3\u00b7';

const GROUND = 0;
const ESC = 1;
const CSI = 2;
const OSC = 3;
const STR = 4;
const ESC_INTER = 5;
const OSC_ESC = 6;
const STR_ESC = 7;

const MAX_OSC = 4096;
const MAX_STR = 1 << 16;
const MAX_CELL = 24;

class Line {
  constructor(cols, style) {
    this.ch = new Array(cols).fill(' ');
    this.st = new Array(cols).fill(style);
    this.w = new Uint8Array(cols).fill(1);
  }
}

export class Terminal {
  constructor(opts = {}) {
    this.cols = clampInt(opts.cols, 2, 500, 80);
    this.rows = clampInt(opts.rows, 1, 500, 24);
    this.onReply = typeof opts.onReply === 'function' ? opts.onReply : null;
    this.styles = [];
    this._styleIds = new Map();
    this._intern('', '', 0);
    this.hardReset();
  }

  hardReset() {
    this.main = this._blankScreen(0);
    this.altBuf = null;
    this.buf = this.main;
    this.x = 0;
    this.y = 0;
    this.wrapPending = false;
    this.fg = '';
    this.bg = '';
    this.flags = 0;
    this._cur = 0;
    this._blank = 0;
    this.top = 0;
    this.bottom = this.rows - 1;
    this.cursorVisible = true;
    this.autowrap = true;
    this.originMode = false;
    this.insertMode = false;
    this.title = '';
    this.scrolled = 0;
    this.viewShift = 0;
    this.usedAlt = false;
    this.maxY = 0;
    this.charsets = ['B', 'B'];
    this.gl = 0;
    this.saved = null;
    this.savedAlt = null;
    this._tabs = new Uint8Array(this.cols);
    for (let i = 8; i < this.cols; i += 8) this._tabs[i] = 1;
    this._state = GROUND;
    this._params = '';
    this._inter = '';
    this._str = '';
    this._last = '';
    this._lastW = 0;
    this._carry = '';
    this._strLen = 0;
    this._mainMargins = null;
  }

  // ---- styles -------------------------------------------------------------

  _intern(fg, bg, flags) {
    const key = fg + '|' + bg + '|' + flags;
    let id = this._styleIds.get(key);
    if (id === undefined) {
      id = this.styles.length;
      this.styles.push({ fg, bg, flags });
      this._styleIds.set(key, id);
    }
    return id;
  }

  _restyle() {
    this._cur = this._intern(this.fg, this.bg, this.flags);
    this._blank = this._intern('', this.bg, 0);
  }

  _blankScreen(style) {
    const s = [];
    for (let i = 0; i < this.rows; i++) s.push(new Line(this.cols, style));
    return s;
  }

  // ---- input --------------------------------------------------------------

  write(data) {
    if (typeof data !== 'string' || data.length === 0) return;
    if (this._carry) {
      data = this._carry + data;
      this._carry = '';
    }
    // Never split a surrogate pair across two writes.
    const lastCode = data.charCodeAt(data.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      this._carry = data.slice(-1);
      data = data.slice(0, -1);
    }
    const n = data.length;
    let i = 0;
    while (i < n) {
      if (this._state === GROUND) {
        let j = i;
        while (j < n) {
          const c = data.charCodeAt(j);
          if (c < 0x20 || (c >= 0x7f && c < 0xa0)) break;
          j++;
        }
        if (j > i) {
          this._print(data.slice(i, j));
          i = j;
          continue;
        }
        this._control(data.charCodeAt(i++));
        continue;
      }
      const c = data.charCodeAt(i++);
      switch (this._state) {
        case ESC: this._esc(c); break;
        case ESC_INTER: this._escInter(c); break;
        case CSI: this._csi(c); break;
        case OSC: this._osc(c); break;
        case OSC_ESC:
          this._oscDone();
          if (c !== 0x5c) { this._state = ESC; this._esc(c); }
          break;
        case STR:
          if (c === 0x1b) this._state = STR_ESC;
          else if (c === 0x18 || c === 0x1a || c === 0x9c) this._state = GROUND;
          else if (++this._strLen > MAX_STR) this._state = GROUND;
          break;
        case STR_ESC:
          if (c === 0x5c) this._state = GROUND;
          else if (c === 0x1b) this._state = STR_ESC;
          else this._state = STR;
          break;
        default: this._state = GROUND;
      }
    }
  }

  _control(c) {
    if (c !== 0x1b) this._last = '';
    switch (c) {
      case 0x08:
        if (this.wrapPending) this.wrapPending = false;
        if (this.x > 0) this.x--;
        break;
      case 0x09: this._tab(1); break;
      case 0x0a: case 0x0b: case 0x0c: this._index(); break;
      case 0x0d: this.x = 0; this.wrapPending = false; break;
      case 0x0e: this.gl = 1; break;
      case 0x0f: this.gl = 0; break;
      case 0x1b: this._state = ESC; break;
      case 0x9b: this._state = CSI; this._params = ''; this._inter = ''; break;
      case 0x9d: this._state = OSC; this._str = ''; break;
      case 0x90: case 0x98: case 0x9e: case 0x9f: this._state = STR; this._strLen = 0; break;
      default: break;
    }
  }

  _esc(c) {
    this._state = GROUND;
    if (c !== 0x5b) this._last = '';
    switch (c) {
      case 0x5b: this._state = CSI; this._params = ''; this._inter = ''; break; // [
      case 0x5d: this._state = OSC; this._str = ''; break; // ]
      case 0x50: case 0x5e: case 0x5f: case 0x58: this._state = STR; this._strLen = 0; break; // P ^ _ X
      case 0x37: this._saveCursor(); break; // 7
      case 0x38: this._restoreCursor(); break; // 8
      case 0x44: this._index(); break; // D
      case 0x45: this.x = 0; this.wrapPending = false; this._index(); break; // E
      case 0x4d: this._reverseIndex(); break; // M
      case 0x48: if (this.x < this.cols) this._tabs[this.x] = 1; break; // H
      case 0x63: this._fullReset(); break; // c
      case 0x28: case 0x29: case 0x2a: case 0x2b: case 0x2d: case 0x2e: case 0x2f: // ( ) * + - . /
      case 0x23: case 0x25: case 0x20: // # % space
        this._state = ESC_INTER;
        this._inter = String.fromCharCode(c);
        break;
      case 0x1b: this._state = ESC; break;
      default: break;
    }
  }

  _fullReset() {
    const reply = this.onReply;
    const styles = this.styles;
    const ids = this._styleIds;
    this.hardReset();
    this.onReply = reply;
    this.styles = styles;
    this._styleIds = ids;
  }

  _escInter(c) {
    this._state = GROUND;
    if (c === 0x1b) { this._state = ESC; return; }
    const ch = String.fromCharCode(c);
    if (this._inter === '(') this.charsets[0] = ch;
    else if (this._inter === ')') this.charsets[1] = ch;
  }

  _osc(c) {
    if (c === 0x07 || c === 0x9c) { this._oscDone(); return; }
    if (c === 0x1b) { this._state = OSC_ESC; return; }
    if (c === 0x18 || c === 0x1a) { this._state = GROUND; return; }
    if (this._str.length < MAX_OSC) this._str += String.fromCharCode(c);
  }

  _oscDone() {
    this._state = GROUND;
    const s = this._str;
    this._str = '';
    const semi = s.indexOf(';');
    if (semi < 0) return;
    const code = s.slice(0, semi);
    if (code === '0' || code === '2') this.title = s.slice(semi + 1).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200);
  }

  _csi(c) {
    if (c >= 0x30 && c <= 0x3f) {
      if (this._params.length < 256) this._params += String.fromCharCode(c);
      return;
    }
    if (c >= 0x20 && c <= 0x2f) {
      if (this._inter.length < 4) this._inter += String.fromCharCode(c);
      return;
    }
    if (c >= 0x40 && c <= 0x7e) {
      this._state = GROUND;
      this._dispatch(String.fromCharCode(c));
      return;
    }
    if (c === 0x1b) { this._state = ESC; return; }
    if (c === 0x18 || c === 0x1a) { this._state = GROUND; return; }
    if (c < 0x20) this._control(c);
    // anything else is ignored and the sequence carries on
  }

  // ---- printing -----------------------------------------------------------

  _print(text) {
    if (this.charsets[this.gl] === '0') {
      let mapped = '';
      for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        mapped += c >= 0x60 && c <= 0x7e ? DEC_GRAPHICS[c - 0x60] : text[i];
      }
      text = mapped;
    }
    let ascii = true;
    for (let i = 0; i < text.length; i++) {
      if (text.charCodeAt(i) > 0x7e) { ascii = false; break; }
    }
    if (ascii) {
      for (let i = 0; i < text.length; i++) this._put(text[i], 1);
      return;
    }
    for (const g of graphemes(text)) this._put(g, graphemeWidth(g));
  }

  _put(g, w) {
    const cols = this.cols;
    if (w === 0) {
      let px = this.wrapPending ? this.x : this.x - 1;
      if (px < 0) return;
      const line = this.buf[this.y];
      if (line.w[px] === 0 && px > 0) px--;
      if (line.ch[px].length < MAX_CELL) line.ch[px] += g;
      return;
    }
    if (this.wrapPending) {
      // The cursor sits just past the last column. With wrapping on, the next
      // character starts a new line. With it off, it overwrites the last cell.
      if (this.autowrap) { this.x = 0; this._index(); }
      else { this.wrapPending = false; if (w === 2) return; }
    }
    if (w === 2 && this.x >= cols - 1) {
      if (!this.autowrap) return;
      const l = this.buf[this.y];
      this._detach(l, this.x, this._cur);
      l.ch[this.x] = ' '; l.st[this.x] = this._cur; l.w[this.x] = 1;
      this.x = 0;
      this._index();
    }
    const line = this.buf[this.y];
    if (this.insertMode) this._insertCells(w);
    this._detach(line, this.x, this._cur);
    if (w === 2) this._detach(line, this.x + 1, this._cur);
    line.ch[this.x] = g; line.st[this.x] = this._cur; line.w[this.x] = w;
    if (w === 2) {
      line.ch[this.x + 1] = ''; line.st[this.x + 1] = this._cur; line.w[this.x + 1] = 0;
    }
    this._last = g;
    this._lastW = w;
    if (this.y > this.maxY) this.maxY = this.y;
    if (this.x + w >= cols) {
      this.x = cols - 1;
      this.wrapPending = true;
    } else {
      this.x += w;
    }
  }

  // A wide character owns two cells. Overwriting either half must clear the other.
  _detach(line, p, style = this._blank) {
    if (p < 0 || p >= this.cols) return;
    if (line.w[p] === 0) {
      if (p > 0) { line.ch[p - 1] = ' '; line.w[p - 1] = 1; line.st[p - 1] = style; }
      line.ch[p] = ' '; line.w[p] = 1; line.st[p] = style;
    } else if (line.w[p] === 2 && p + 1 < this.cols) {
      line.ch[p + 1] = ' '; line.w[p + 1] = 1; line.st[p + 1] = style;
    }
  }

  _fill(line, from, to) {
    from = Math.max(0, from);
    to = Math.min(this.cols, to);
    if (from >= to) return;
    this._detach(line, from);
    this._detach(line, to - 1);
    for (let i = from; i < to; i++) { line.ch[i] = ' '; line.st[i] = this._blank; line.w[i] = 1; }
  }

  _insertCells(n) {
    const line = this.buf[this.y];
    const cols = this.cols;
    n = Math.min(n, cols - this.x);
    if (n <= 0) return;
    if (line.w[this.x] === 0) {
      // Inserting in the middle of a wide character: its first half goes blank,
      // the second half becomes an ordinary blank that keeps its colours.
      if (this.x > 0) { line.ch[this.x - 1] = ' '; line.w[this.x - 1] = 1; line.st[this.x - 1] = this._blank; }
      line.ch[this.x] = ' '; line.w[this.x] = 1;
    }
    for (let i = cols - 1; i >= this.x + n; i--) {
      line.ch[i] = line.ch[i - n]; line.st[i] = line.st[i - n]; line.w[i] = line.w[i - n];
    }
    for (let i = this.x; i < this.x + n; i++) { line.ch[i] = ' '; line.st[i] = this._blank; line.w[i] = 1; }
    this._repairEnd(line);
  }

  _deleteCells(n) {
    const line = this.buf[this.y];
    const cols = this.cols;
    n = Math.min(n, cols - this.x);
    if (n <= 0) return;
    this._detach(line, this.x);
    this._detach(line, this.x + n - 1);
    for (let i = this.x; i < cols - n; i++) {
      line.ch[i] = line.ch[i + n]; line.st[i] = line.st[i + n]; line.w[i] = line.w[i + n];
    }
    for (let i = cols - n; i < cols; i++) { line.ch[i] = ' '; line.st[i] = this._blank; line.w[i] = 1; }
    if (line.w[this.x] === 0) { line.ch[this.x] = ' '; line.w[this.x] = 1; }
  }

  _repairEnd(line) {
    // A wide character pushed half over the edge is gone. What is left of it
    // is cleared like any erased cell, with the colours in force now.
    const last = this.cols - 1;
    if (line.w[last] === 2) { line.ch[last] = ' '; line.w[last] = 1; line.st[last] = this._blank; }
  }

  // ---- cursor and scrolling ----------------------------------------------

  _tab(n) {
    if (this.wrapPending) return;
    while (n-- > 0) {
      let x = this.x + 1;
      while (x < this.cols - 1 && !this._tabs[x]) x++;
      this.x = Math.min(this.cols - 1, x);
    }
  }

  _backTab(n) {
    this.wrapPending = false;
    while (n-- > 0) {
      let x = this.x - 1;
      while (x > 0 && !this._tabs[x]) x--;
      this.x = Math.max(0, x);
    }
  }

  _index() {
    this.wrapPending = false;
    if (this.y === this.bottom) this._scrollUp(1, true);
    else if (this.y < this.rows - 1) this.y++;
    if (this.y > this.maxY) this.maxY = this.y;
  }

  _reverseIndex() {
    this.wrapPending = false;
    if (this.y === this.top) this._scrollDown(1);
    else if (this.y > 0) this.y--;
  }

  // `fromLineFeed` is true when output ran off the bottom, which is what fills
  // a real terminal's scrollback. An explicit scroll command does not.
  _scrollUp(n, fromLineFeed = false) {
    n = Math.min(n, this.bottom - this.top + 1);
    if (n <= 0) return;
    for (let k = 0; k < n; k++) {
      this.buf.splice(this.top, 1);
      this.buf.splice(this.bottom, 0, new Line(this.cols, this._blank));
    }
    if (fromLineFeed && this.buf === this.main && this.top === 0) {
      this.scrolled += n;
      if (this.bottom === this.rows - 1) this.viewShift += n;
    }
    this.maxY = this.rows - 1;
  }

  _scrollDown(n, blankStyle = this._blank) {
    n = Math.min(n, this.bottom - this.top + 1);
    for (let k = 0; k < n; k++) {
      this.buf.splice(this.bottom, 1);
      this.buf.splice(this.top, 0, new Line(this.cols, blankStyle));
    }
  }

  _moveTo(x, y) {
    this.wrapPending = false;
    this.x = Math.max(0, Math.min(this.cols - 1, x));
    this.y = Math.max(0, Math.min(this.rows - 1, y));
    if (this.y > this.maxY) this.maxY = this.y;
  }

  _saveCursor() {
    const main = this.buf === this.main;
    // On the main screen the saved row follows its line when the screen scrolls, as in xterm.js.
    const s = { x: this.x, y: this.y + (main ? this.scrolled : 0), fg: this.fg, bg: this.bg, flags: this.flags, charsets: this.charsets.slice(), gl: this.gl };
    if (main) this.saved = s;
    else this.savedAlt = s;
  }

  _restoreCursor() {
    const s = this.buf === this.main ? this.saved : this.savedAlt;
    this.wrapPending = false;
    if (!s) {
      // Nothing was saved: go home with default colours, as xterm does.
      this.x = 0; this.y = 0;
      this.fg = ''; this.bg = ''; this.flags = 0;
      this.charsets = ['B', 'B'];
      this.gl = 0;
      this._restyle();
      return;
    }
    this.x = Math.min(s.x, this.cols - 1);
    this.y = Math.max(0, Math.min(s.y - (this.buf === this.main ? this.scrolled : 0), this.rows - 1));
    this.fg = s.fg; this.bg = s.bg; this.flags = s.flags;
    this.charsets = s.charsets.slice();
    this.gl = s.gl;
    this._restyle();
  }

  _enterAlt(clear) {
    if (this.buf === this.main) {
      this.altBuf = this._blankScreen(clear ? this._blank : 0);
      this.buf = this.altBuf;
      this.usedAlt = true;
      this._mainMargins = [this.top, this.bottom];
      this.top = 0;
      this.bottom = this.rows - 1;
    }
  }

  _exitAlt() {
    if (this.buf !== this.main) {
      this.buf = this.main;
      this.altBuf = null;
      this.top = this._mainMargins ? this._mainMargins[0] : 0;
      this.bottom = this._mainMargins ? this._mainMargins[1] : this.rows - 1;
    }
  }

  // ---- control sequences --------------------------------------------------

  _dispatch(final) {
    let raw = this._params;
    let priv = '';
    if (raw.length && '<=>?'.includes(raw[0])) { priv = raw[0]; raw = raw.slice(1); }
    const params = raw.length ? raw.split(';').map(parseParam) : [];
    const p = (i, def) => {
      const v = params[i];
      if (!v || v[0] === null || v[0] === 0) return def;
      return v[0];
    };
    const p0 = (i, def) => {
      const v = params[i];
      if (!v || v[0] === null) return def;
      return v[0];
    };
    const inter = this._inter;
    const last = this._last;
    this._last = '';
    const buf = this.buf;
    const cols = this.cols;
    const rows = this.rows;

    if (inter) {
      if (inter === '!' && final === 'p') this._softReset();
      return;
    }

    if (priv === '?') {
      if (final === 'h' || final === 'l') {
        const on = final === 'h';
        for (const v of params) this._decMode(v[0], on);
      }
      return;
    }
    if (priv === '>') {
      if (final === 'c' && this.onReply) this.onReply('\x1b[>0;276;0c');
      return;
    }
    if (priv) return;

    switch (final) {
      case 'A': {
        const n = p(0, 1);
        this._moveTo(this.x, this.y >= this.top ? Math.max(this.top, this.y - n) : this.y - n);
        break;
      }
      case 'B': case 'e': {
        const n = p(0, 1);
        this._moveTo(this.x, this.y <= this.bottom ? Math.min(this.bottom, this.y + n) : this.y + n);
        break;
      }
      case 'C': case 'a': this._moveTo(this.x + p(0, 1), this.y); break;
      case 'D': this._moveTo(this.x - p(0, 1), this.y); break;
      case 'E': {
        const n = p(0, 1);
        this._moveTo(0, this.y <= this.bottom ? Math.min(this.bottom, this.y + n) : this.y + n);
        break;
      }
      case 'F': {
        const n = p(0, 1);
        this._moveTo(0, this.y >= this.top ? Math.max(this.top, this.y - n) : this.y - n);
        break;
      }
      case 'G': case '`': this._moveTo(p(0, 1) - 1, this.y); break;
      case 'd': this._moveTo(this.x, p(0, 1) - 1 + (this.originMode ? this.top : 0)); break;
      case 'H': case 'f': {
        let y = p(0, 1) - 1;
        if (this.originMode) y = Math.min(this.bottom, y + this.top);
        this._moveTo(p(1, 1) - 1, y);
        break;
      }
      case 'I': this._tab(p(0, 1)); break;
      case 'Z': this._backTab(p(0, 1)); break;
      case 'J': {
        const mode = p0(0, 0);
        const line = buf[this.y];
        const ex = this.wrapPending ? cols : this.x;
        if (mode === 0) {
          this._fill(line, ex, cols);
          for (let i = this.y + 1; i < rows; i++) this._fill(buf[i], 0, cols);
        } else if (mode === 1) {
          this._fill(line, 0, ex + 1);
          for (let i = 0; i < this.y; i++) this._fill(buf[i], 0, cols);
        } else if (mode === 2) {
          for (let i = 0; i < rows; i++) this._fill(buf[i], 0, cols);
        }
        break;
      }
      case 'K': {
        const mode = p0(0, 0);
        const line = buf[this.y];
        const ex = this.wrapPending ? cols : this.x;
        if (mode === 0) this._fill(line, ex, cols);
        else if (mode === 1) this._fill(line, 0, ex + 1);
        else if (mode === 2) this._fill(line, 0, cols);
        break;
      }
      case 'X': this.wrapPending = false; this._fill(buf[this.y], this.x, this.x + p(0, 1)); break;
      case '@': this.wrapPending = false; this._insertCells(p(0, 1)); break;
      case 'P': this.wrapPending = false; this._deleteCells(p(0, 1)); break;
      case 'L': {
        this.wrapPending = false;
        if (this.y < this.top || this.y > this.bottom) break;
        const n = Math.min(p(0, 1), this.bottom - this.y + 1);
        for (let k = 0; k < n; k++) {
          buf.splice(this.bottom, 1);
          buf.splice(this.y, 0, new Line(cols, this._blank));
        }
        this.x = 0;
        this.wrapPending = false;
        break;
      }
      case 'M': {
        this.wrapPending = false;
        if (this.y < this.top || this.y > this.bottom) break;
        const n = Math.min(p(0, 1), this.bottom - this.y + 1);
        for (let k = 0; k < n; k++) {
          buf.splice(this.y, 1);
          buf.splice(this.bottom, 0, new Line(cols, this._blank));
        }
        this.x = 0;
        this.wrapPending = false;
        break;
      }
      case 'S': this._scrollUp(p(0, 1)); break;
      case 'T': if (params.length <= 1) this._scrollDown(p(0, 1), 0); break;
      case 'b': {
        if (!last) break;
        const n = Math.min(p(0, 1), cols * rows);
        for (let k = 0; k < n; k++) this._put(last, this._lastW);
        this._last = '';
        break;
      }
      case 'm': this._sgr(params); break;
      case 'r': {
        const top = p(0, 1);
        const bottom = Math.min(p(1, rows), rows);
        if (bottom > top) {
          this.top = top - 1;
          this.bottom = bottom - 1;
          this._moveTo(0, this.originMode ? this.top : 0);
        }
        break;
      }
      case 's': if (params.length === 0) this._saveCursor(); break;
      case 'u': if (params.length === 0) this._restoreCursor(); break;
      case 'h': case 'l':
        for (const v of params) if (v[0] === 4) this.insertMode = final === 'h';
        break;
      case 'g': {
        const mode = p0(0, 0);
        if (mode === 0) this._tabs[this.x] = 0;
        else if (mode === 3) this._tabs.fill(0);
        break;
      }
      case 'n':
        if (!this.onReply) break;
        if (p0(0, 0) === 6) this.onReply('\x1b[' + (this.y + 1) + ';' + (this.x + 1) + 'R');
        else if (p0(0, 0) === 5) this.onReply('\x1b[0n');
        break;
      case 'c':
        if (this.onReply && p0(0, 0) === 0) this.onReply('\x1b[?62;22c');
        break;
      default: break;
    }
  }

  _decMode(mode, on) {
    switch (mode) {
      case 6: this.originMode = on; this._moveTo(0, on ? this.top : 0); break;
      case 7: this.autowrap = on; break;
      case 25: this.cursorVisible = on; break;
      case 47: case 1047:
        if (on) this._enterAlt(false);
        else this._exitAlt();
        break;
      case 1048:
        if (on) this._saveCursor();
        else this._restoreCursor();
        break;
      case 1049:
        if (on) { this._saveCursor(); this._enterAlt(true); } else { this._exitAlt(); this._restoreCursor(); }
        break;
      default: break;
    }
  }

  _softReset() {
    this.fg = ''; this.bg = ''; this.flags = 0;
    this._restyle();
    this.top = 0; this.bottom = this.rows - 1;
    this.cursorVisible = true; this.autowrap = true; this.originMode = false; this.insertMode = false;
    this.charsets = ['B', 'B']; this.gl = 0;
    this.saved = null; this.savedAlt = null;
    this.wrapPending = false;
  }

  _sgr(params) {
    if (params.length === 0) params = [[0]];
    for (let i = 0; i < params.length; i++) {
      const sub = params[i];
      const v = sub[0] === null ? 0 : sub[0];
      if (v === 0) { this.fg = ''; this.bg = ''; this.flags = 0; }
      else if (v === 1) this.flags |= FLAG.BOLD;
      else if (v === 2) this.flags |= FLAG.DIM;
      else if (v === 3) this.flags |= FLAG.ITALIC;
      else if (v === 4) {
        if (sub.length > 1 && sub[1] === 0) this.flags &= ~FLAG.UNDERLINE;
        else this.flags |= FLAG.UNDERLINE;
      }
      else if (v === 7) this.flags |= FLAG.INVERSE;
      else if (v === 8) this.flags |= FLAG.HIDDEN;
      else if (v === 9) this.flags |= FLAG.STRIKE;
      else if (v === 21) this.flags |= FLAG.UNDERLINE;
      else if (v === 22) this.flags &= ~(FLAG.BOLD | FLAG.DIM);
      else if (v === 23) this.flags &= ~FLAG.ITALIC;
      else if (v === 24) this.flags &= ~FLAG.UNDERLINE;
      else if (v === 27) this.flags &= ~FLAG.INVERSE;
      else if (v === 28) this.flags &= ~FLAG.HIDDEN;
      else if (v === 29) this.flags &= ~FLAG.STRIKE;
      else if (v >= 30 && v <= 37) this.fg = String(v - 30);
      else if (v === 39) this.fg = '';
      else if (v >= 40 && v <= 47) this.bg = String(v - 40);
      else if (v === 49) this.bg = '';
      else if (v >= 90 && v <= 97) this.fg = String(v - 90 + 8);
      else if (v >= 100 && v <= 107) this.bg = String(v - 100 + 8);
      else if (v === 38 || v === 48 || v === 58) {
        let color = null;
        if (sub.length > 1) {
          // colon form: 38:5:n or 38:2:[space]:r:g:b
          if (sub[1] === 5 && sub.length >= 3) color = indexColor(sub[2]);
          else if (sub[1] === 2 && sub.length >= 5) {
            const off = sub.length >= 6 ? 3 : 2;
            color = rgbColor(sub[off], sub[off + 1], sub[off + 2]);
          }
        } else {
          const kind = params[i + 1] ? params[i + 1][0] : null;
          if (kind === 5) {
            color = indexColor(params[i + 2] ? params[i + 2][0] : 0);
            i += 2;
          } else if (kind === 2) {
            color = rgbColor(val(params[i + 2]), val(params[i + 3]), val(params[i + 4]));
            i += 4;
          } else {
            i += 1;
          }
        }
        if (color !== null) {
          if (v === 38) this.fg = color;
          else if (v === 48) this.bg = color;
        }
      }
    }
    this._restyle();
  }

  // ---- reading the screen -------------------------------------------------

  /** The cursor column as a terminal would draw it. */
  get cursorX() { return Math.min(this.x, this.cols - 1); }

  /** A string that changes whenever the visible content of a row changes. */
  rowKey(y) {
    const line = this.buf[y];
    const end = this._contentEnd(line);
    if (end === 0) return '';
    let key = '';
    let last = -1;
    for (let i = 0; i < end; i++) {
      const s = line.st[i];
      if (s !== last) { key += '\u0001' + s + '\u0002'; last = s; }
      key += line.w[i] === 0 ? '\u0003' : line.ch[i];
    }
    return key;
  }

  _contentEnd(line) {
    let end = this.cols;
    while (end > 0) {
      const i = end - 1;
      if (line.ch[i] !== ' ') break;
      const st = this.styles[line.st[i]];
      if (st.bg !== '' || (st.flags & (FLAG.INVERSE | FLAG.UNDERLINE | FLAG.STRIKE))) break;
      end--;
    }
    return end;
  }

  /** Cells of a row as [{ ch, w, style }] with trailing blanks dropped. */
  rowCells(y) {
    const line = this.buf[y];
    const end = this._contentEnd(line);
    const cells = [];
    for (let i = 0; i < end; i++) cells.push({ ch: line.ch[i], w: line.w[i], style: this.styles[line.st[i]] });
    return cells;
  }

  /** Plain text of a row. */
  rowText(y) {
    const line = this.buf[y];
    let s = '';
    for (let i = 0; i < this.cols; i++) s += line.ch[i];
    return s.replace(/\s+$/, '');
  }

  /** Plain text of the whole screen with trailing blank lines dropped. */
  text() {
    const out = [];
    for (let y = 0; y < this.rows; y++) out.push(this.rowText(y));
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n');
  }
}

function clampInt(v, min, max, def) {
  const n = Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : def;
  if (!Number.isFinite(n) || n === 0) return def;
  return Math.max(min, Math.min(max, n));
}

function parseParam(s) {
  if (s === '') return [null];
  if (s.indexOf(':') < 0) {
    const n = parseInt(s, 10);
    return [Number.isFinite(n) ? Math.min(n, 99999) : null];
  }
  return s.split(':').map((x) => {
    if (x === '') return 0;
    const n = parseInt(x, 10);
    return Number.isFinite(n) ? Math.min(n, 99999) : 0;
  });
}

function val(p) {
  return p && p[0] !== null ? p[0] : 0;
}

function indexColor(n) {
  n = Number(n) | 0;
  return String(Math.max(0, Math.min(255, n)));
}

function rgbColor(r, g, b) {
  const h = (v) => Math.max(0, Math.min(255, Number(v) | 0)).toString(16).padStart(2, '0');
  return '#' + h(r) + h(g) + h(b);
}
