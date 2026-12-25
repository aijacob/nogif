# Contributing to nogif

Thanks for helping. Bug reports, themes, fixes to how a program is drawn and docs fixes are all welcome.

## Set up

```bash
git clone https://github.com/aijacob/nogif.git
cd nogif
npm install          # only for the tests: nogif itself has no dependencies
npm test             # about ten seconds
node bin/nogif.js "git status"
```

Node 20 or newer. On macOS and Linux you also need Python 3, which is normally there already.

## Reporting something that is drawn wrong

The most useful report has three things:

1. The tape or the command you ran.
2. What you expected to see. A screenshot of your own terminal is perfect.
3. The recording: add `--cast bug.cast` to the command and attach the file. It holds exactly what the program printed, so the problem can be replayed on any machine. Look through it first, it is plain text, and remove anything private.

## How the code is laid out

| File | What it does |
| --- | --- |
| `src/tape.js` | Reads a tape into settings and steps |
| `src/capture.js`, `src/ptyhelper.py` | Run one command and collect what it prints, with timing |
| `src/director.js` | Turns the steps into one timed session: prompt, typing, output, pauses |
| `src/term.js` | The terminal emulator: turns the session into a screen of cells |
| `src/timeline.js` | Writes down what every line of the screen showed, and when |
| `src/svg.js`, `src/boxdraw.js` | Draw that as an SVG |
| `src/redact.js` | Hides private details |
| `src/cast.js` | Reads and writes asciinema recordings |
| `src/cli.js` | The command line |

## Tests

- `npm test` runs everything in `test/`. Tests that need a real terminal are skipped where there is none.
- The emulator is compared with xterm.js on hand-picked sequences and on random ones. For a longer hunt: `NOGIF_FUZZ=20000 npm test`. When the two disagree, the test prints the smallest input that shows it.
- If you fix how something is drawn, add the sequence to `CASES` in `test/term-reference.test.js`, or a test next to the code you changed.
- `npm run demos` makes the pictures in the README again. `npm run demos:check` fails if one of them no longer matches. Commit the pictures together with the change that altered them.

## Adding a theme

Add it to `THEMES` in `src/themes.js`: a background, a text colour and the sixteen terminal colours. The tests check that it is complete and readable. Then run `npm run demos` so it appears in the theme picture.

## Pull requests

- Keep nogif free of dependencies.
- One change per pull request, with a line in `CHANGELOG.md` under "Unreleased".
- Write in plain language. No em dashes, no marketing filler.
- The README and the docs are tested too: an option or a tape instruction that is not documented fails `npm test`.

## Code of conduct

Be kind. See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
