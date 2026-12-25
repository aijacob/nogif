import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultRules, userRules, replaceInChunks, replaceInText } from '../src/redact.js';

const MASK = '\u2022'.repeat(8);
const rules = defaultRules({ home: '/Users/athul' });
const clean = (text) => replaceInText(text, rules);

test('the home folder becomes ~', () => {
  assert.equal(clean('cd /Users/athul/code/app && ls /Users/athul'), 'cd ~/code/app && ls ~');
  assert.equal(replaceInText('C:\\Users\\athul\\app and C:/Users/athul/app', defaultRules({ home: 'C:\\Users\\athul' })), '~\\app and ~/app');
});

test('a very short home folder is left alone', () => {
  assert.equal(replaceInText('/ and /r here', defaultRules({ home: '/r' })).includes('~'), false);
});

test('well-known kinds of keys are masked', () => {
  const samples = [
    'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8',
    'github_pat_' + '11ABCDEFG0abcdefghijkl_mnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV',
    'sk-' + 'proj-abcdefghijklmnopqrstuvwxyz123456',
    'AKIA' + 'IOSFODNN7EXAMPLE',
    'xoxb-' + '123456789012-abcdefghijkl',
    'npm_' + 'abcdefghijklmnopqrstuvwxyz0123456789',
    'eyJhbGciOiJIUzI1NiJ9.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0.' + 'dozjgNryP4J3jVmNHl0w5N',
  ];
  for (const s of samples) {
    const out = clean(`using ${s} now`);
    assert.equal(out, `using ${MASK} now`, s);
  }
});

test('values next to a name that says secret are masked, and the name stays', () => {
  assert.equal(clean('API_KEY=abcdef123456'), 'API_KEY=' + MASK);
  assert.equal(clean('export STRIPE_SECRET="sk_live_abcdef"'), 'export STRIPE_SECRET="' + MASK + '"');
  assert.equal(clean('password: hunter2hunter2'), 'password: ' + MASK);
  assert.equal(clean('"token": "abc123def456"'), '"token": "' + MASK + '"');
  assert.equal(clean('DB_PASSWORD=s3cr3t-value other=fine'), 'DB_PASSWORD=' + MASK + ' other=fine');
});

test('ordinary text is not touched', () => {
  for (const s of ['12 tests passed in 0.4s', 'token expired, please log in', 'password: ', 'key=ab', 'commit 3f2a9c1 by sk-8', 'https://example.test/a?b=c', 'secret santa list', 'tokens: 12']) {
    assert.equal(clean(s), s, s);
  }
});

test('a match that is split between chunks is still found, and timing is kept', () => {
  const chunks = [{ t: 0, data: 'path /Users/a' }, { t: 50, data: 'thul/app\r\nAPI_' }, { t: 90, data: 'KEY=abcdef' }, { t: 120, data: '123456 ok' }];
  const out = replaceInChunks(chunks, rules);
  assert.equal(out.map((c) => c.data).join(''), `path ~/app\r\nAPI_KEY=${MASK} ok`);
  // The replacement lands where the match began; a chunk left empty is dropped.
  assert.deepEqual(out.map((c) => [c.t, c.data]), [[0, 'path ~'], [50, `/app\r\nAPI_KEY=${MASK}`], [120, ' ok']]);
});

test('chunks are left exactly alone when nothing matches', () => {
  const chunks = [{ t: 0, data: 'hello ' }, { t: 10, data: 'world' }];
  assert.deepEqual(replaceInChunks(chunks, rules), chunks);
});

test('your own replacements work as plain text and as patterns', () => {
  const mine = userRules([
    { pattern: 'acme-prod-7', regex: false, flags: '', to: 'my-server' },
    { pattern: 'user-(\\d+)', regex: true, flags: '', to: 'user-$1-x' },
    { pattern: 'a.b', regex: false, flags: '', to: '$1' },
  ]);
  assert.equal(replaceInText('ssh acme-prod-7 as user-42 then a.b and axb', mine), 'ssh my-server as user-42-x then $1 and axb');
});
