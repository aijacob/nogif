<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
    <img src="assets/logo.svg" width="260" alt="nogif logo">
  </picture>
</p>

<div align="center">

# Animated terminal demos for your README

</div>

<p align="center">Turn real terminal commands into one small, sharp SVG. No GIF needed.<br>Light and dark mode included. CI tells you when the demo goes out of date.</p>

<p align="center">
  <a href="https://github.com/aijacob/nogif/actions/workflows/ci.yml"><img src="https://github.com/aijacob/nogif/actions/workflows/ci.yml/badge.svg?branch=main" alt="Test status"></a>
  <a href="https://www.npmjs.com/package/nogif"><img src="https://img.shields.io/npm/v/nogif?color=8250df" alt="npm version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache_2.0-8250df" alt="Apache 2.0 licence"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-20%2B-8250df" alt="Node 20 or newer"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/runtime_dependencies-0-8250df" alt="No runtime dependencies"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> &nbsp;|&nbsp;
  <a href="#script-a-terminal-demo-with-a-tape">Tapes</a> &nbsp;|&nbsp;
  <a href="#catch-out-of-date-demos-in-ci">CI check</a> &nbsp;|&nbsp;
  <a href="#light-and-dark-mode-themes">Themes</a> &nbsp;|&nbsp;
  <a href="#nogif-compared-with-vhs-asciinema-svg-term-and-termsvg">Compare</a> &nbsp;|&nbsp;
  <a href="#frequently-asked-questions">Questions</a>
</p>

<p align="center">
  <img src="assets/hero.svg" alt="Animated terminal demo made with nogif. npm test runs and three test files pass, then npm run build shows a progress bar and a table of file sizes.">
</p>

**nogif is a free, open source command line tool that turns terminal commands into an animated SVG for a GitHub README or a documentation site.** It runs your commands for real, types them out on screen, and writes one image file. You don't need a screen recorder, ffmpeg or a browser, and the only thing to install is Node.

Use it instead of a terminal GIF when you want a demo that:

- stays sharp at any zoom, because the text is drawn as text
- follows the reader's light or dark mode from a single file
- is small enough to commit (the one above is under 30 kB)
- can be made again with one command when your tool changes
- fails the build when it no longer shows what your commands print

## Quick start

Run this in your project's folder:

```bash
npx nogif "npm test"
```

It runs `npm test`, writes `demo.svg`, and prints the line to paste into your README:

```md
![my-tool](demo.svg)
```

To type less, install the command once. The rest of this page assumes you did:

```bash
npm install -g nogif
```

Now show several commands, with a title and a theme:

```bash
nogif "git status" "git log --oneline -5" --title my-tool --theme dracula
```

nogif needs Node 20 or newer. It runs on macOS, Linux and Windows, with [some limits on Windows](#limits).

## Why use an SVG instead of a terminal GIF?

| A GIF or video of your terminal | An animated SVG from nogif |
| --- | --- |
| Blurry when zoomed, or on a sharp screen | Text drawn as text: sharp at any size |
| Often several megabytes | Usually 10 to 40 kB, about a quarter of that when served compressed |
| One colour scheme | Follows light and dark mode |
| Recorded by hand, with typos, waiting and retakes | Written down once, typed for you, the same every time |
| Out of date as soon as the output changes, and nobody notices | `nogif check` fails the build |
| Needs a screen recorder or a video encoder | Needs Node, and has no dependencies |
| Shows whatever was on your screen | Hides your home folder path and anything that looks like a key |

## Script a terminal demo with a tape

For more than a couple of commands, write a tape: a short text file that says what to run and how the demo should look. This is the whole tape behind the picture at the top:

```
@title old-port-site
@size 68x17
@output ../assets/hero.svg
@cwd site

@caption nogif runs your real commands and draws the terminal
$ npm test
@highlight 29 passed
@pause 2.6

@caption The result is an SVG: sharp at any size, small enough to commit
$ npm run build
@highlight 14.2 kB
@pause 3
```

```bash
nogif init         # writes a starter demo.tape
nogif demo.tape    # runs it and writes demo.svg next to it
```

| Line | What it does |
| --- | --- |
| `$ npm test` | Types the command, runs it for real, and shows what it prints |
| `> some text` | Prints a line without running anything |
| `@caption text` | Shows a caption under the terminal |
| `@highlight text` | Draws a box around that text on screen. `/pattern/` works too |
| `@pause 2` | Waits two seconds |
| `@hide` and `@show` | Run set-up and clean-up steps without showing them |
| `@wait`, `@send`, `@key` | Answer a program that asks questions |
| `@title`, `@size`, `@theme` | How the window looks |
| `@volatile durations` | Tells the check which parts of the output may change |

Every instruction is described in [docs/tape.md](docs/tape.md).

Three things worth knowing:

- **The commands are real, the timing is edited.** What a command prints is shown as it happened, but any silence longer than a second is cut to a second. Typing is simulated at a steady human pace, and is the same on every run.
- **Each command gets its own shell**, in the folder the tape is in. `cd` and `export NAME=value` are remembered from one line to the next.
- **A tape runs commands on your machine**, exactly like a shell script. Read a tape before you run one you did not write.

## Catch out of date demos in CI

![A terminal runs nogif check. One demo is fresh, one is stale: its command now prints a flag called --to where the picture still shows --target. Then nogif check --update redoes it.](assets/check.svg)

Every SVG made from a tape carries a fingerprint of what its commands printed. `nogif check` runs your tapes again and compares:

```bash
nogif check            # every .tape under the current folder
nogif check docs       # or only some folders or tapes
nogif check --update   # redo the ones that are out of date
```

It exits with 1 when a demo is stale or missing, so it can guard a pull request. In GitHub Actions:

```yaml
- uses: actions/checkout@v7
- uses: aijacob/nogif@v1.0.0
```

Some output is different on every run without being wrong: how long a build took, today's date, a commit id. Mark those in the tape and the check looks past them:

```
@volatile durations
@volatile dates
@volatile hashes
@volatile /build \d+/
```

Only what the commands print is compared, as plain text. Timing, colours and the look of the picture are not, so the check gives the same answer on your laptop and in CI. The demos in this README are checked this way [on every push](.github/workflows/ci.yml).

## Record interactive command line programs

![A terminal runs node create.js. The program asks for a project name and whether to add a test setup. Both answers are typed in, and the project is created.](assets/interactive.svg)

```
$ node create.js
@wait "Project name:"
@send old-port-site
@key enter
@wait "(y/n)"
@send y
@key enter
```

`@wait` holds until the text appears, `@send` types into the running program, and `@key` presses a key such as `enter`, `down`, `tab` or `ctrl+c`. Full-screen programs such as pagers and editors are drawn too.

## Light and dark mode themes

![The same five lines of terminal output drawn in twelve themes: github-light, github-dark, dracula, nord, one-dark, tokyo-night, catppuccin, catppuccin-latte, gruvbox, solarized-dark, solarized-light and monokai.](assets/themes.svg)

The default theme is `auto`: GitHub's light colours on a light page and its dark colours on a dark one, in a single file. `catppuccin-auto` and `solarized-auto` are pairs as well. Any theme above can be used on its own:

```bash
nogif "npm test" --theme tokyo-night
nogif themes       # lists them all
```

Chrome, Edge and Firefox pick the side that matches the page the picture sits on. Older versions of Safari always show the light side. If you want full control, ask for two files and use GitHub's own way of switching between them:

```bash
nogif demo.tape --split    # also writes demo-light.svg and demo-dark.svg
```

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="demo-dark.svg">
  <img src="demo-light.svg" alt="my-tool">
</picture>
```

For readers who have asked their system for less motion, the file says to show the last frame as a still picture.

## Terminal screenshots as SVG

```bash
nogif "npm test" --static                      # one frame: the final screen
git log --oneline --color=always -8 | nogif -  # a picture of output you already have
```

Programs usually drop their colours when their output is piped, which is why the second line asks for them. The first form does not need that.

## Convert asciinema recordings to SVG

nogif reads [asciinema](https://asciinema.org) recordings (`.cast`, versions 1 to 3) and can write them:

```bash
nogif session.cast               # turn a recording into an SVG
nogif demo.tape --cast demo.cast # keep the session as a recording as well
```

## Command line options

<details>
<summary><b>Every option of the command line</b></summary>

```
nogif "npm test"                 run a command, write demo.svg
nogif "git status" "git log -3"  several commands, one after another
nogif demo.tape                  run a tape (a short script for the demo)
nogif session.cast               convert an asciinema recording
mytool | nogif -                 a still image of piped output
nogif init                       write a starter demo.tape
nogif check [tapes or folders]   fail if a demo no longer matches its commands
nogif themes                     list the themes

-o, --out <file>      where to write the SVG
--theme <name>        auto (default, follows light or dark), dracula, nord ...
--window <style>      mac (default), plain or none
--title <text>        text in the title bar
--cols <n>            width in characters (default 80)
--rows <n|auto>       height in lines (default auto: as tall as the output)
--max-rows <n>        tallest picture when the height is auto (default 30)
--font-size <px>      default 14
--padding <px>        space around the text
--prompt <text>       default "$ "
--prompt-color <name> magenta (default), green, cyan ... or none
--typing <ms>         time per key (default 55), or "instant"
--speed <x>           play real output faster or slower (default 1)
--max-idle <s>        longest silent wait to keep (default 1)
--hold <s>            how long the last frame stays (default 2.5)
--no-loop             play once
--no-progress         hide the thin progress line
--no-cursor           hide the cursor
--static              one still image of the final screen
--split               also write -light and -dark files for <picture>
--cast <file>         also save the session as an asciinema file
--update              with check: rewrite demos that are out of date
--no-redact           keep home folder paths and things that look like keys
--pty <auto|on|off>   run inside a real terminal (macOS and Linux)
--shell <name>        bash, sh, zsh, pwsh, powershell, cmd or a path
--timeout <s>         stop a command after this long (default 60)
--cwd <dir>           run commands in this folder
--json                print a summary for scripts
-q, --quiet           print nothing but errors
-h, --help            this text
-v, --version         version
```

Options given on the command line win over the same settings in a tape. Exit codes: 0 fine, 1 a demo is out of date, 2 the request made no sense.

</details>

## GitHub Action

```yaml
name: Demos
on: [pull_request]
jobs:
  demos:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      # install whatever your tapes need to run, then:
      - uses: aijacob/nogif@v1.0.0
        with:
          path: docs        # optional: tapes or folders, separated by spaces
```

The job fails when a demo no longer matches its commands, and the log shows the lines that changed. To have the demos redone for you instead, run the action with `update: true` and commit the result in a later step.

## Agent skill for coding agents

A coding agent can make the demo for a project it has just built, and check the demos before it opens a pull request. The skill teaches it how:

```bash
npx skills add aijacob/nogif
```

For scripts and agents, `--json` prints one summary instead of text: the files written, their size, the exit code of each command, and any warnings.

## Use it as a JavaScript library

```bash
npm install nogif
```

```js
import fs from 'node:fs';
import { record, render } from 'nogif';

const recording = await record(['npm test', 'npm run build'], { settings: { title: 'my-tool' } });
fs.writeFileSync('demo.svg', render(recording, { theme: 'nord' }));
```

`record` also takes the text of a tape. `render` takes the options of the command line (`theme`, `window`, `fontSize`, `static` and so on), and a theme can be your own palette: `{ bg, fg, colors: [16 colours] }`. Types are included.

## How it works

- nogif has its own terminal emulator. It is compared with xterm.js, the emulator inside VS Code, on hand-picked cases and on thousands of random ones in every test run, cell by cell.
- On macOS and Linux each command runs inside a real terminal, so it prints what it prints for you: colours, spinners, progress bars, full-screen programs.
- The picture is drawn with CSS inside the SVG. There is no script in the file and it loads nothing from anywhere, which is why it works in an `<img>` tag on GitHub, on npm and in most documentation tools.
- Lines, blocks and table borders are drawn as shapes, so tables line up and progress bars have no gaps, whatever font the reader has. Letters are pinned to the grid for the same reason.
- A program that cannot animate an SVG, for example a converter to PNG, shows the final frame with the right colours.

## Limits

- **Windows.** Commands run without a real terminal there. Most programs still print in colour, and typed answers work, but full-screen programs and some spinners do not. Under WSL everything works. The Windows path is new and has had far less use than macOS and Linux, so please report what you find.
- **Fonts.** The picture uses the reader's own monospace font. Icons from patched fonts ("Nerd Fonts") cannot travel inside an image, so they are left blank, and nogif tells you. The usual prompt arrows and the branch sign are drawn.
- **One shell per command.** Aliases and shell functions do not carry over from one line to the next.
- **Not drawn:** images inside the terminal (sixel, kitty), clickable links, blinking text, the mouse.
- **Long sessions make big files.** A demo is best kept under a minute. nogif tells you when a file gets large for a README.
- **No GIF and no video.** That is the point, but if you need an MP4 for social media, use a recorder.

## nogif compared with VHS, asciinema, svg-term and termsvg

| | nogif | [VHS](https://github.com/charmbracelet/vhs) | [asciinema](https://asciinema.org) with [svg-term-cli](https://github.com/marionebl/svg-term-cli) | [termsvg](https://github.com/MrMarble/termsvg) |
| --- | --- | --- | --- | --- |
| What you get | Animated SVG, still SVG, asciinema file | GIF, MP4, WebM, PNG frames | Animated SVG | Animated SVG, asciinema file |
| How you make it | One command, or a script | A script | You record a live session | You record a live session |
| What it needs | Node | ttyd and ffmpeg | asciinema and Node | One binary |
| Light and dark mode in one file | Yes | No, a GIF has fixed colours | Not documented | Not documented |
| Out of date demos | `nogif check` finds and redoes them | Can write a text file for you to compare | Not documented | Not documented |

This is taken from each project's own README in late 2026, so look there for anything newer.

Pick VHS when you need a GIF or a video, or your own font in the picture. Pick asciinema when you want to show a live session as it happened. Pick nogif when the demo lives in a README and should stay true as the code changes.

## Frequently asked questions

<details>
<summary><b>How do I add a terminal demo to a GitHub README?</b></summary>

Run `npx nogif "your command"` in your project, commit the `demo.svg` it writes, and add `![my-tool](demo.svg)` to the README. GitHub shows it like any other image, and the animation plays by itself.

</details>

<details>
<summary><b>Do animated SVG files play in a GitHub README?</b></summary>

Yes. It is an ordinary image, so the Markdown line `![my-tool](demo.svg)` is all it takes. GitHub, npm, GitLab and most documentation sites show SVG images with their animation.

</details>

<details>
<summary><b>Does it run the commands, or fake the output?</b></summary>

The commands run and the output is theirs. Three things are edited, and all three can be changed: the typing is simulated, long silences are shortened, and private details are hidden. If you want to print text without running anything, a `>` line does that, and it is visible in the tape.

</details>

<details>
<summary><b>My output has timings in it. Will the CI check fail every time?</b></summary>

Not once you say so. `@volatile durations` covers values such as `1.2s` and `340 ms`. When a check fails and only numbers differ, nogif suggests this line itself.

</details>

<details>
<summary><b>Does it hide passwords and API keys?</b></summary>

The path of your home folder becomes `~`. Common key formats (GitHub, GitLab, npm, AWS, Stripe, Slack and similar tokens), passwords inside addresses such as `postgres://user:password@host`, authorization headers, and values next to names such as `password`, `token` or `api_key` become dots. This covers the commands as they are typed as well as what they print. `@replace` in a tape hides anything else. `--no-redact` turns it all off. It is a safety net, not a guarantee, so still look at the picture before you publish it.

</details>

<details>
<summary><b>Can nogif make a GIF or a video?</b></summary>

Not from nogif. Use `--cast` to save the session as an asciinema recording, and any tool that reads those can make a GIF or a video from it.

</details>

<details>
<summary><b>Can nogif run VHS tape files?</b></summary>

No. Both tools call the file a tape, but the lines are written differently. nogif recognises a VHS tape, says so, and `nogif check` skips it, so the two can live in one repository.

</details>

<details>
<summary><b>Why does it need Python on macOS and Linux?</b></summary>

To give each command a real terminal without installing anything. Node cannot open one by itself, and the usual add-on has to be compiled when you install it. Python 3 is already on those systems, so nogif asks it. Without Python, nogif still works, the way it does on Windows.

</details>

## Contributing

Bug reports with the tape or the command that went wrong are the most useful thing you can send. See [CONTRIBUTING.md](CONTRIBUTING.md). To report a security problem, see [SECURITY.md](SECURITY.md).

```bash
npm test             # the whole test suite, about ten seconds
npm run demos        # make the pictures in this README again
npm run demos:check  # fail if any of them is out of date
```

## Licence

[Apache 2.0](LICENSE). Made by [Athul Iyju Jacob](https://athuliyjujacob.com) at Old Port.

**Using nogif in your own project?** If you share it or something built on it, keep the [NOTICE](https://github.com/aijacob/nogif/blob/main/NOTICE) file with it, as the licence asks. A visible credit is optional and always welcome:

```md
[![Made with nogif](https://img.shields.io/badge/made_with-nogif-8250df)](https://github.com/aijacob/nogif)
```
