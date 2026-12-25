import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTape, TapeError, unescape, parsePattern, isVhsTape } from '../src/tape.js';

const fails = (text, re) => assert.throws(() => parseTape(text), (e) => e instanceof TapeError && re.test(e.message), text);

test('reads commands, printed lines and comments', () => {
  const tape = parseTape(['# a comment', '', '$ npm test', '> \\e[32mdone\\e[0m', '   $ git status   '].join('\n'));
  assert.deepEqual(tape.steps.map((s) => s.type), ['cmd', 'out', 'cmd']);
  assert.equal(tape.steps[0].command, 'npm test');
  assert.equal(tape.steps[0].line, 3);
  assert.equal(tape.steps[1].text, '\x1b[32mdone\x1b[0m');
  assert.equal(tape.steps[2].command, 'git status');
});

test('a backslash at the end of a line continues the command', () => {
  const tape = parseTape('$ curl -s example.test \\\n    | jq .name \\\n    | sort\n$ next');
  assert.equal(tape.steps[0].command, 'curl -s example.test | jq .name | sort');
  assert.equal(tape.steps[1].command, 'next');
});

test('a printed line keeps its own spacing', () => {
  assert.equal(parseTape('>   indented').steps[0].text, '  indented');
  assert.equal(parseTape('>').steps[0].text, '');
});

test('reads settings', () => {
  const { settings } = parseTape([
    '@title "My tool"', '@size 100x30', '@theme dracula', '@window plain', '@font-size 16', '@padding 20',
    '@hold 4', '@loop off', '@progress no', '@cursor false', '@pty off', '@redact off', '@end-prompt off',
    '@max-rows 40', '@output docs/demo.svg',
  ].join('\n'));
  assert.deepEqual(settings, {
    title: 'My tool', cols: 100, rows: 30, theme: 'dracula', window: 'plain', fontSize: 16, padding: 20,
    hold: 4, loop: false, progress: false, cursor: false, pty: 'off', redact: false, endPrompt: false,
    maxRows: 40, output: 'docs/demo.svg',
  });
});

test('size accepts auto for the height', () => {
  assert.deepEqual(parseTape('@size 72xauto').settings, { cols: 72, rows: 'auto' });
  assert.deepEqual(parseTape('@size 72 x 20').settings, { cols: 72, rows: 20 });
  assert.equal(parseTape('@rows auto').settings.rows, 'auto');
  fails('@size big', /@size looks like 80x24/);
});

test('names are forgiving about case and underscores', () => {
  assert.equal(parseTape('@Font_Size 12').settings.fontSize, 12);
  assert.equal(parseTape('@TITLE x').settings.title, 'x');
});

test('settings that change part of the way through become steps in order', () => {
  const { steps } = parseTape(['@prompt "> "', '@prompt-color green', '$ one', '@typing instant', '@speed 2', '@max-idle 0.5', '@shell zsh', '@cwd sub', '@timeout 5', '@gap 2', '$ two'].join('\n'));
  assert.deepEqual(steps.filter((s) => s.type === 'set').map((s) => [s.key, s.value]), [
    ['prompt', '> '], ['promptColor', 'green'], ['typing', 0], ['speed', 2], ['maxIdle', 0.5], ['shell', 'zsh'], ['cwd', 'sub'], ['timeout', 5], ['gap', 2],
  ]);
  assert.deepEqual(steps.map((s) => s.type), ['set', 'set', 'cmd', 'set', 'set', 'set', 'set', 'set', 'set', 'set', 'cmd']);
});

test('typing speed can be written several ways', () => {
  const typing = (v) => parseTape('@typing ' + v).steps[0].value;
  assert.equal(typing('40'), 40);
  assert.equal(typing('80ms'), 80);
  assert.equal(typing('0.05s'), 50);
  assert.equal(typing('instant'), 0);
  assert.equal(typing('off'), 0);
});

test('reads pauses with or without a unit', () => {
  const seconds = (v) => parseTape('@pause ' + v).steps[0].seconds;
  assert.equal(seconds('2'), 2);
  assert.equal(seconds('1.5s'), 1.5);
  assert.equal(seconds('500ms'), 0.5);
  fails('@pause', /@pause needs a number/);
  fails('@pause soon', /needs a number/);
  fails('@pause 9999', /between 0 and 120/);
});

test('reads captions, highlights and the screen actions', () => {
  const { steps } = parseTape(['@caption Install it once', '@caption "  quoted  "', '@caption off', '@caption', '@highlight 3 passed', '@highlight /\\d+ ms/i', '@clear', '@hide', '@show', '@type "git commit"'].join('\n'));
  assert.deepEqual(steps.slice(0, 4).map((s) => s.text), ['Install it once', '  quoted  ', '', '']);
  assert.deepEqual([steps[4].pattern, steps[4].regex], ['3 passed', false]);
  assert.deepEqual([steps[5].pattern, steps[5].regex, steps[5].flags], ['\\d+ ms', true, 'i']);
  assert.deepEqual(steps.slice(6).map((s) => s.type), ['clear', 'hide', 'show', 'type']);
  assert.equal(steps[9].text, 'git commit');
});

test('interactive steps belong to the command above them', () => {
  const { steps } = parseTape(['$ npm init', '@wait "package name:"', '@send my-tool', '@key enter', '@sleep 0.5', '@wait /version/', '@key down down enter', '@key ctrl+c', '$ ls'].join('\n'));
  assert.equal(steps.length, 2);
  assert.deepEqual(steps[0].script.map((s) => s.do), ['wait', 'send', 'key', 'sleep', 'wait', 'key', 'key', 'key', 'key']);
  assert.equal(steps[0].script[0].pattern, 'package name:');
  assert.equal(steps[0].script[1].text, 'my-tool');
  assert.equal(steps[0].script[2].data, '\r');
  assert.equal(steps[0].script[3].seconds, 0.5);
  assert.equal(steps[0].script[4].regex, true);
  assert.equal(steps[0].script[5].data, '\x1b[B');
  assert.equal(steps[0].script[8].data, '\x03');
  assert.deepEqual(steps[1].script, []);
});

test('interactive steps without a command above them are explained', () => {
  fails('@wait ready', /@wait belongs right after a \$ command/);
  fails('@send x', /@send belongs right after a \$ command/);
  fails('@key enter', /@key belongs right after a \$ command/);
  fails('@sleep 1', /@sleep belongs right after a \$ command\. Use @pause between commands/);
  fails('$ a\n@pause 1\n@send x', /line 3: @send belongs/);
  fails('$ a\n@key hyperspace', /unknown key "hyperspace"/);
});

test('reads environment values, replacements and volatile patterns', () => {
  const tape = parseTape(['@env API_URL=https://example.test', '@env NAME="two words"', '@replace /user-\\d+/ user-1', '@replace "Old Port" "A Company"', '@replace secret', '@volatile durations', '@volatile /\\d+ files/'].join('\n'));
  assert.deepEqual(tape.steps.map((s) => [s.name, s.value]), [['API_URL', 'https://example.test'], ['NAME', 'two words']]);
  assert.deepEqual(tape.settings.replace, [
    { pattern: 'user-\\d+', regex: true, flags: '', to: 'user-1' },
    { pattern: 'Old Port', regex: false, flags: '', to: 'A Company' },
    { pattern: 'secret', regex: false, flags: '', to: '' },
  ]);
  assert.deepEqual(tape.settings.volatile, [{ preset: 'durations' }, { pattern: '\\d+ files', regex: true, flags: '' }]);
  fails('@env nothing', /@env looks like NAME=value/);
  fails('@volatile', /@volatile needs a pattern/);
});

test('mistakes are reported with the line number and a suggestion', () => {
  fails('$ ok\n@captoin hello', /^line 2: unknown instruction @captoin\. Did you mean @caption\?$/);
  fails('@zzzzzz', /^line 1: unknown instruction @zzzzzz\.$/);
  fails('just some text', /line 1: lines start with \$, >, @ or #/);
  fails('$', /a \$ line needs a command/);
  fails('@loop maybe', /@loop takes on or off/);
  fails('@cols wide', /@cols needs a number/);
  fails('@cols 80.5', /@cols needs a whole number/);
  fails('@highlight', /@highlight needs the text/);
  fails('@highlight /(/', /not a valid pattern/);
  fails('@type', /@type needs the text/);
});

test('handles Windows line endings and a byte order mark', () => {
  const tape = parseTape('\ufeff@title x\r\n$ echo hi\r\n> out\r\n');
  assert.equal(tape.settings.title, 'x');
  assert.deepEqual(tape.steps.map((s) => s.type), ['cmd', 'out']);
  assert.equal(tape.steps[0].command, 'echo hi');
});

test('a tape written for VHS is recognised and explained, not half-read', () => {
  const vhs = '# my demo\n\nOutput demo.gif\nSet FontSize 32\nType "echo hi"\nSleep 500ms\nEnter\n';
  assert.equal(isVhsTape(vhs), true);
  fails(vhs, /^This is a tape for VHS\. nogif tapes are written differently/);
  for (const first of ['Type@500ms "slow"', 'Require echo', 'Ctrl+C', 'Hide', 'Enter 2', 'Set Shell "bash"', 'Wait+Screen /ok/']) assert.equal(isVhsTape(first), true, first);
  for (const ours of ['$ Type "x"', '> Output', '@title Set', '# Output demo.gif\n$ ls', '', 'Typewriter', 'Settings']) assert.equal(isVhsTape(ours), false, ours);
});

test('an empty tape is allowed', () => {
  assert.deepEqual(parseTape(''), { settings: {}, steps: [] });
  assert.deepEqual(parseTape('# only a comment\n\n'), { settings: {}, steps: [] });
});

test('unescape understands the usual ways to write a control character', () => {
  assert.equal(unescape('\\e[1m \\x1b[0m \\033[2m \\u2714 \\t \\n \\\\ \\"'), '\x1b[1m \x1b[0m \x1b[2m \u2714 \t \n \\ "');
  assert.equal(unescape('C:\\Users\\me'), 'C:\\Users\\me', 'ordinary backslashes are left alone');
});

test('parsePattern tells plain text from a pattern', () => {
  assert.deepEqual(parsePattern('hello world'), { pattern: 'hello world', regex: false, flags: '' });
  assert.deepEqual(parsePattern('"/usr/bin/"'), { pattern: '/usr/bin/', regex: false, flags: '' });
  assert.deepEqual(parsePattern('/a+b/gi'), { pattern: 'a+b', regex: true, flags: 'i' });
});
