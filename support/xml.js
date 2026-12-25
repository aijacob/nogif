// A small, strict check that a string is well-formed XML. It exists to catch
// escaping mistakes in the SVG writer without pulling in a parser.

const NAME = /^[A-Za-z_:][A-Za-z0-9_:.-]*/;
const ENTITY = /^&(?:lt|gt|amp|quot|apos|#[0-9]+|#x[0-9a-fA-F]+);/;

function checkText(text, where) {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 0x3c) throw new Error(`a bare "<" in ${where}`);
    if (c === 0x26 && !ENTITY.test(text.slice(i, i + 12))) throw new Error(`a bare "&" in ${where}: ${JSON.stringify(text.slice(i, i + 12))}`);
    if ((c < 0x20 && c !== 9 && c !== 10 && c !== 13) || c === 0xfffe || c === 0xffff) throw new Error(`a character XML does not allow (U+${c.toString(16)}) in ${where}`);
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new Error(`half of a character pair in ${where}`);
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) throw new Error(`half of a character pair in ${where}`);
  }
}

/** Returns { elements, ids } or throws with a description of what is wrong. */
export function parseXml(xml) {
  const stack = [];
  const ids = new Set();
  const elements = [];
  let i = 0;
  let roots = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    const text = lt < 0 ? xml.slice(i) : xml.slice(i, lt);
    if (stack.length) checkText(text, `<${stack[stack.length - 1]}>`);
    else if (text.trim() !== '') throw new Error('text outside the root element');
    if (lt < 0) break;
    i = lt;
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i + 4);
      if (end < 0) throw new Error('a comment that never ends');
      if (xml.slice(i + 4, end).includes('--')) throw new Error('"--" inside a comment');
      i = end + 3;
      continue;
    }
    if (xml.startsWith('<?', i)) {
      const end = xml.indexOf('?>', i);
      if (end < 0) throw new Error('a processing instruction that never ends');
      i = end + 2;
      continue;
    }
    if (xml.startsWith('</', i)) {
      const end = xml.indexOf('>', i);
      const name = xml.slice(i + 2, end).trim();
      const open = stack.pop();
      if (open !== name) throw new Error(`</${name}> closes <${open}>`);
      i = end + 1;
      continue;
    }
    i++;
    const nm = NAME.exec(xml.slice(i, i + 80));
    if (!nm) throw new Error(`a "<" that starts no tag near ${JSON.stringify(xml.slice(i - 1, i + 30))}`);
    const name = nm[0];
    i += name.length;
    const attrs = {};
    for (;;) {
      const ws = /^\s*/.exec(xml.slice(i, i + 200))[0].length;
      i += ws;
      if (xml[i] === '>') { i++; stack.push(name); if (stack.length === 1) roots++; break; }
      if (xml.startsWith('/>', i)) { i += 2; if (stack.length === 0) roots++; break; }
      if (!ws) throw new Error(`attributes of <${name}> run together`);
      const an = NAME.exec(xml.slice(i, i + 80));
      if (!an) throw new Error(`a broken attribute in <${name}> near ${JSON.stringify(xml.slice(i, i + 30))}`);
      i += an[0].length;
      if (xml[i] !== '=') throw new Error(`attribute ${an[0]} of <${name}> has no value`);
      const q = xml[i + 1];
      if (q !== '"' && q !== "'") throw new Error(`attribute ${an[0]} of <${name}> is not quoted`);
      const end = xml.indexOf(q, i + 2);
      if (end < 0) throw new Error(`attribute ${an[0]} of <${name}> never ends`);
      const val = xml.slice(i + 2, end);
      checkText(val, `attribute ${an[0]} of <${name}>`);
      if (an[0] in attrs) throw new Error(`attribute ${an[0]} appears twice in <${name}>`);
      attrs[an[0]] = val;
      i = end + 1;
    }
    if (attrs.id !== undefined) {
      if (ids.has(attrs.id)) throw new Error(`id ${attrs.id} is used twice`);
      ids.add(attrs.id);
    }
    elements.push({ name, attrs });
  }
  if (stack.length) throw new Error(`<${stack[stack.length - 1]}> is never closed`);
  if (roots !== 1) throw new Error(`expected one root element, found ${roots}`);
  return { elements, ids };
}
