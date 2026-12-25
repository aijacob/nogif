import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runTape, tapeFromCommands, transcriptText } from '../src/director.js';
import { tempDir, finalScreen } from '../support/tmp.js';

const dry = (tape, opts = {}) => runTape(tape, { dryRun: true, ...opts });
const outputs = (rec) => rec.events.filter((e) => e.type === 'o');
const joined = (rec) => outputs(rec).map((e) => e.data).join('');

test('shows a prompt at once, types the command and ends on a fresh prompt', async () => {
  const rec = await dry('$ echo hi');
  assert.equal(rec.events[0].t, 0);
  assert.match(rec.events[0].data, /\$/);
  assert.equal(finalScreen(rec).text(), '$ echo hi\n\n$');
  assert.deepEqual(rec.commands, [{ command: 'echo hi', code: 0, pty: false, ms: 0, timedOut: undefined, hidden: undefined }]);
  assert.ok(rec.duration > 2.5);
});

test('typing is spread over time, one key at a time, and is the same every run', async () => {
  const a = await dry('$ npm test');
  const typed = outputs(a).filter((e) => /^\x1b\[1m.\x1b\[0m$/.test(e.data));
  assert.equal(typed.map((e) => e.data[4]).join(''), 'npm test');
  for (let i = 1; i < typed.length; i++) assert.ok(typed[i].t > typed[i - 1].t);
  const perKey = (typed[typed.length - 1].t - typed[0].t) / (typed.length - 1);
  assert.ok(perKey > 0.03 && perKey < 0.09, `about 55 ms a key, got ${Math.round(perKey * 1000)}`);
  assert.deepEqual((await dry('$ npm test')).events, a.events);
});

test('typing can be instant or slower', async () => {
  const instant = await dry('@typing instant\n$ npm test');
  assert.ok(outputs(instant).some((e) => e.data === '\x1b[1mnpm test\x1b[0m'));
  const slow = await dry('@typing 200\n$ npm test');
  const fast = await dry('@typing 20\n$ npm test');
  assert.ok(slow.duration > fast.duration + 1);
});

test('the prompt can be changed and coloured', async () => {
  const rec = await dry('@prompt "> "\n@prompt-color cyan\n$ ls\n@prompt-color none\n@prompt "% "\n$ pwd');
  const all = joined(rec);
  assert.ok(all.includes('\x1b[1;36m>\x1b[0m '));
  assert.ok(all.includes('\x1b[0m% '));
  assert.equal(finalScreen(rec).text(), '> ls\n\n% pwd\n\n%');
});

test('a prompt change takes effect on the very next prompt, also the first', async () => {
  const rec = await dry('@prompt "A> "\n$ one\n@prompt "B> "\n@gap 0\n$ two\n@gap 2\n@prompt "C> "');
  assert.equal(finalScreen(rec).text(), 'A> one\nB> two\n\n\nC>');
});

test('the last prompt can be left out', async () => {
  assert.equal(finalScreen(await dry('@end-prompt off\n$ echo hi')).text(), '$ echo hi');
});

test('printed lines appear without a prompt and without running anything', async () => {
  const rec = await dry('> Welcome\n> to the demo\n$ ls');
  assert.equal(finalScreen(rec).text(), 'Welcome\nto the demo\n\n$ ls\n\n$');
  assert.equal(rec.commands.length, 1);
  assert.equal(rec.events[0].data.startsWith('Welcome'), true, 'no prompt is shown before text that is only printed');
});

test('a caption above the first command is there from the first frame', async () => {
  const rec = await dry('@caption Install it\n$ npm i\n@caption Then run it\n$ npm start\n@caption off');
  const captions = rec.events.filter((e) => e.type === 'caption');
  assert.deepEqual(captions.map((c) => c.text), ['Install it', 'Then run it', '']);
  assert.equal(captions[0].t, 0);
  const firstKeyOfSecond = outputs(rec).filter((e) => e.data === '\x1b[1mn\x1b[0m')[1];
  assert.ok(captions[1].t <= firstKeyOfSecond.t && captions[1].t > firstKeyOfSecond.t - 0.5, 'the second caption arrives as its command starts');
  assert.ok(captions[2].t > captions[1].t);
});

test('a pause after a command replaces the wait nogif would have chosen', async () => {
  const plain = await dry('$ a\n$ b');
  const paused = await dry('$ a\n@pause 5\n$ b');
  assert.ok(Math.abs(paused.duration - plain.duration - 4.2) < 1e-6);
  const twice = await dry('$ a\n@pause 5\n@pause 1\n$ b');
  assert.ok(Math.abs(twice.duration - paused.duration - 1) < 1e-6, 'a second pause adds to the first');
});

test('the last frame is held, and the hold can be changed', async () => {
  const a = await dry('$ a');
  const b = await dry('@hold 10\n$ a');
  assert.ok(Math.abs(b.duration - a.duration - 7.5) < 1e-6);
});

test('hidden steps run but are not shown or checked', async (t) => {
  const dir = tempDir(t);
  const rec = await runTape('@hide\n$ node -e "require(\'fs\').writeFileSync(\'made.txt\',\'x\')"\n@caption never shown\n@show\n$ node -p "require(\'fs\').existsSync(\'made.txt\')"', { cwd: dir });
  assert.equal(rec.commands.length, 2);
  assert.equal(rec.commands[0].hidden, true);
  assert.deepEqual(rec.transcript.map((x) => x.output), ['true']);
  assert.equal(joined(rec).includes('writeFileSync'), false);
  assert.equal(rec.events.some((e) => e.type === 'caption'), false);
});

test('a hidden step that fails is reported with what it printed', async (t) => {
  const rec = await runTape('@hide\n$ node -e "console.log(String.fromCharCode(111,111,112,115));process.exit(2)"\n@show\n$ node -p "1"', { cwd: tempDir(t) });
  assert.equal(rec.warnings.length, 1);
  assert.match(rec.warnings[0], /^line 2: the hidden command "node -e .*" ended with exit code 2\. It printed:\n {4}oops$/);
});

test('a folder that does not exist is named, instead of blaming the program', async (t) => {
  const rec = await runTape('@cwd nowhere\n$ node -p "1"', { cwd: tempDir(t) });
  assert.match(rec.warnings[0], /^line 2: The folder to run in does not exist: .*nowhere$/);
  assert.equal(rec.commands[0].code, null);
});

test('cd is remembered from one command to the next', async (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, 'sub dir', 'deeper'), { recursive: true });
  const rec = await runTape('$ cd "sub dir"\n$ node -p "require(\'path\').basename(process.cwd())"\n$ cd deeper\n$ node -p "require(\'path\').basename(process.cwd())"\n@cwd .\n$ node -p "require(\'path\').basename(process.cwd())"', { cwd: dir });
  assert.deepEqual(rec.transcript.map((x) => x.output), ['', 'sub dir', '', 'deeper', path.basename(dir)]);
  assert.equal(rec.commands[0].code, 0);
});

test('cd understands home and "back", and leaves anything cleverer to the shell', async (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, 'one'));
  fs.mkdirSync(path.join(dir, 'two'));
  const where = '$ node -p "require(\'path\').basename(process.cwd())"';
  const rec = await runTape(['$ cd one', '$ cd ../two', '$ cd -', where, '$ cd', '$ node -p "process.cwd()===require(\'fs\').realpathSync(require(\'os\').homedir())||process.cwd()===require(\'os\').homedir()"'].join('\n'), { cwd: dir });
  assert.equal(rec.transcript[3].output, 'one');
  assert.equal(rec.transcript[5].output, 'true');
  // "cd one && ..." is a command line, not a change of folder for what follows.
  const chained = await runTape(['$ cd one && node -p "require(\'path\').basename(process.cwd())"', where].join('\n'), { cwd: dir });
  assert.deepEqual(chained.transcript.map((x) => x.output), ['one', path.basename(dir)]);
});

test('cd into a folder that is not there shows what the shell says', async (t) => {
  const dir = tempDir(t);
  const rec = await runTape('$ cd nowhere-at-all\n$ node -p "require(\'path\').basename(process.cwd())"', { cwd: dir });
  assert.notEqual(rec.commands[0].code, 0);
  assert.ok(rec.transcript[0].output.length > 0, 'the complaint of the shell is in the picture');
  assert.equal(rec.transcript[1].output, path.basename(dir), 'and the next command still runs where it was');
  assert.deepEqual(rec.warnings, []);
});

test('exported values and @env reach later commands', async (t) => {
  const rec = await runTape('$ export GREETING=hello\n$ export WHO="the world"\n@env MARK=!\n$ node -p "process.env.GREETING+\' \'+process.env.WHO+process.env.MARK"', { cwd: tempDir(t) });
  assert.equal(rec.transcript[2].output, 'hello the world!');
});

test('records how each command ended', async (t) => {
  const rec = await runTape('$ node -e "process.exit(3)"\n$ node -p "1+1"', { cwd: tempDir(t) });
  assert.deepEqual(rec.commands.map((c) => c.code), [3, 0]);
  assert.equal(rec.transcript[1].output, '2');
  assert.deepEqual(rec.warnings, []);
});

test('a command that runs too long is stopped and reported', async (t) => {
  const rec = await runTape('@timeout 1\n$ node -e "console.log(123);setTimeout(function(){},30000)"\n$ node -p "7"', { cwd: tempDir(t) });
  assert.equal(rec.commands[0].timedOut, true);
  assert.match(rec.warnings[0], /^line 2: "node -e .*" was stopped after 1 seconds\. Raise the limit with @timeout/);
  assert.equal(rec.transcript[0].output, '123', 'what it printed before that is kept');
  assert.equal(rec.transcript[1].output, '7', 'and the demo carries on');
});

test('keeps private things out unless told otherwise', async (t) => {
  const dir = tempDir(t);
  const cmd = '$ node -p "\'API_KEY=abcdef123456 \'+require(\'os\').homedir()"';
  const safe = await runTape(cmd, { cwd: dir });
  assert.equal(safe.transcript[0].output, 'API_KEY=\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022 ~');
  const raw = await runTape('@redact off\n' + cmd, { cwd: dir });
  assert.match(raw.transcript[0].output, /^API_KEY=abcdef123456 .+/);
});

test('a secret typed as part of a command is masked on screen and in the saved note, but still used', async (t) => {
  const dir = tempDir(t);
  const rec = await runTape('@caption Using sk-abcdefghijklmnopqrstuvwxyz\n$ export API_TOKEN=abcdef123456\n$ node -p "process.env.API_TOKEN.length"\n> key sk-abcdefghijklmnopqrstuvwxyz\n@type "login --password=hunter2hunter2"', { cwd: dir });
  const everything = JSON.stringify(rec.events) + JSON.stringify(rec.transcript);
  assert.equal(everything.includes('abcdef123456'), false);
  assert.equal(everything.includes('sk-abcdefghijklmnopqrstuvwxyz'), false);
  assert.equal(everything.includes('hunter2hunter2'), false);
  assert.equal(rec.transcript[0].command, 'export API_TOKEN=\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022');
  assert.equal(rec.transcript[1].output, '12', 'the real value was passed to the command');
  assert.equal(rec.commands[0].command, 'export API_TOKEN=abcdef123456', 'the summary for you keeps what you wrote');
});

test('your own replacements are applied to the output', async (t) => {
  const rec = await runTape('@replace /build-\\d+/ build-1\n@replace internal.example.test my-server\n$ node -p "\'build-98231 on internal.example.test\'"', { cwd: tempDir(t) });
  assert.equal(rec.transcript[0].output, 'build-1 on my-server');
  assert.ok(joined(rec).includes('build-1 on my-server'));
});

test('the fingerprint of the output is steady, and volatile parts are left out of it', async (t) => {
  const dir = tempDir(t);
  const stable = '$ node -p "\'same every time\'"';
  assert.equal((await runTape(stable, { cwd: dir })).outHash, (await runTape(stable, { cwd: dir })).outHash);
  assert.notEqual((await runTape(stable, { cwd: dir })).outHash, (await runTape('$ node -p "\'different\'"', { cwd: dir })).outHash);
  const clock = '$ node -p "\'took \'+process.hrtime.bigint()+\' ticks\'"';
  assert.notEqual((await runTape(clock, { cwd: dir })).outHash, (await runTape(clock, { cwd: dir })).outHash);
  const masked = '@volatile /\\d+ ticks/\n' + clock;
  const a = await runTape(masked, { cwd: dir });
  assert.equal(a.outHash, (await runTape(masked, { cwd: dir })).outHash);
  assert.equal(a.transcript[0].output, 'took ~');
  assert.match(joined(a), /took \d+ ticks/, 'the picture still shows the real text');
});

test('the built-in volatile kinds cover durations, dates and hashes', async (t) => {
  const rec = await runTape('@volatile durations\n@volatile dates\n@volatile hashes\n$ node -p "\'done in 1.24s (340 ms) at 2026-12-25T09:14:02Z commit 3f2a9c1e, 12 files, v2.4.1\'"', { cwd: tempDir(t) });
  assert.equal(rec.transcript[0].output, 'done in ~ (~) at ~ commit ~, 12 files, v2.4.1');
});

test('colours in real output are kept', async (t) => {
  const rec = await runTape('$ node -e "process.stdout.write(String.fromCharCode(27)+\'[32mgreen\'+String.fromCharCode(27)+\'[0m\')"', { cwd: tempDir(t) });
  const term = finalScreen(rec);
  const row = term.text().split('\n').indexOf('green');
  assert.ok(row > 0);
  assert.equal(term.rowCells(row)[0].style.fg, '2');
});

test('a program that leaves the terminal in a mess does not spoil what follows', async (t) => {
  const rec = await runTape('$ node -e "process.stdout.write(String.fromCharCode(27)+\'[31;7mred\'+String.fromCharCode(27)+\'[?25l\'+String.fromCharCode(27)+\'[?1049h\')"\n$ node -p "1"', { cwd: tempDir(t) });
  const term = finalScreen(rec);
  assert.equal(term.cursorVisible, true);
  assert.equal(term.buf, term.main, 'back on the normal screen');
  const promptRow = term.text().split('\n').findIndex((line) => line.startsWith('$ node -p'));
  assert.ok(promptRow > 0);
  assert.equal(term.rowCells(promptRow)[2].style.flags & 16, 0, 'the next command is not drawn inverse');
});

test('interactive steps drive a program that asks questions', async (t) => {
  const program = "process.stdout.write('name? ');process.stdin.once('data',function(d){console.log('hello '+String(d).trim());process.exit(0)})";
  const rec = await runTape(`$ node -e "${program}"\n@wait "name?"\n@send Athul\n@key enter`, { cwd: tempDir(t), state: { typing: 5 } });
  assert.match(rec.transcript[0].output, /hello Athul/);
  assert.equal(rec.commands[0].code, 0);
});

test('@clear wipes the screen and @type types without running', async () => {
  const rec = await dry('> old text\n@clear\n@type "git push"\n> pushed');
  assert.equal(finalScreen(rec).text(), '$ git push\npushed\n\n$');
  assert.deepEqual(rec.commands, []);
});

test('overrides win over the tape and starting values can be given', async () => {
  const rec = await dry('@title from tape\n@size 90x20\n$ ls', { overrides: { title: 'mine', cols: 100 }, state: { prompt: '# ', typing: 0 } });
  assert.equal(rec.title, 'mine');
  assert.equal(rec.cols, 100);
  assert.equal(rec.rows, 20);
  assert.equal(finalScreen(rec).text(), '# ls\n\n#');
  const defaults = await dry('$ ls');
  assert.deepEqual([defaults.cols, defaults.rows, defaults.title], [80, null, '']);
});

test('sizes are kept within limits', async () => {
  assert.equal((await dry('@cols 5\n$ ls')).cols, 20);
  assert.equal((await dry('@cols 5000\n$ ls')).cols, 300);
  assert.equal((await dry('@rows 5000\n$ ls')).rows, 100);
});

test('each step is announced as it starts', async () => {
  const seen = [];
  await dry('@caption hi\n$ a\n> b', { onStep: (s) => seen.push(s.type) });
  assert.deepEqual(seen, ['caption', 'cmd', 'out']);
});

test('highlights are placed after the output they point at and end with the next line', async () => {
  const rec = await dry('> 3 passed\n@highlight 3 passed\n$ next');
  const h = rec.events.find((e) => e.type === 'highlight');
  const printed = outputs(rec).find((e) => e.data.includes('3 passed'));
  assert.ok(h.t > printed.t);
  assert.ok(h.until > h.t && h.until < rec.duration);
  const last = await dry('> 3 passed\n@highlight 3 passed');
  assert.equal(last.events.find((e) => e.type === 'highlight').until, last.duration);
});

test('plain commands become a tape, and a transcript reads like a session', async () => {
  const tape = tapeFromCommands(['ls', 'pwd'], { cols: 60 });
  assert.deepEqual(tape.settings, { cols: 60 });
  assert.deepEqual(tape.steps.map((s) => [s.type, s.command, s.line]), [['cmd', 'ls', 1], ['cmd', 'pwd', 2]]);
  assert.equal(transcriptText([{ command: 'ls', output: 'a\nb' }, { command: 'cd x', output: '' }]), '$ ls\na\nb\n$ cd x');
});
