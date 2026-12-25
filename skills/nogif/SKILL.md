---
name: nogif
description: Make an animated SVG terminal demo for a README from the project's real commands, and check that existing demos still match. Use when asked for a terminal demo, demo GIF or screencast.
---

# nogif

Runs real commands and writes a small animated SVG that plays in a README. No screen recorder, no ffmpeg, no browser. Needs Node 20 or newer.

## Before you run anything

A tape runs its commands for real, on this machine, like a shell script.

- Only put commands in a demo that are safe to run here: nothing that deletes, publishes, deploys, pays, or needs credentials. If the best demo needs one of those, ask the user first.
- Read a tape before running one you did not write.
- Prefer commands that work from a fresh checkout. Do set-up and clean-up inside `@hide` and `@show`.

## Make a demo

For one or two commands:

```bash
npx --yes github:aijacob/nogif "npm test" --title my-tool --json
```

For anything more, write a tape. Save it next to the README as `demo.tape`:

```
@title my-tool
@size 80xauto

@caption Run the tests
$ npm test
@highlight passed
@pause 2

@caption Build it
$ npm run build
```

```bash
npx --yes github:aijacob/nogif demo.tape --json
```

The JSON has `file`, `bytes`, `seconds`, `commands` (each with its exit `code`), `warnings` and `markdown`. Then:

1. Look at `commands`. A non-zero `code` means the demo shows a failure. Fix the command, do not publish the failure, unless a failure is what the demo is about.
2. Read every entry in `warnings` and fix what it names, for example a `@highlight` that found nothing.
3. Put the `markdown` line in the README, near the top. Replace its alt text with one sentence that says what happens in the demo, for people who cannot see it.
4. Commit the tape and the SVG together.

What makes a good demo:

- Two to four commands that a new user would run first. Under 30 seconds.
- Captions say why, not what. The command is already on screen.
- One `@highlight` per command at most, on the result that matters.
- Use `@size 80x18` or similar when the output is long, so it scrolls instead of making a very tall picture.

## Tape lines

| Line | Meaning |
| --- | --- |
| `$ command` | Typed, run for real, output shown. Each runs in its own shell in the tape's folder. `cd` and `export NAME=value` carry over. |
| `> text` | Printed without running anything. `\e[32m` style colour codes work. |
| `@caption text`, `@caption off` | Caption under the terminal. |
| `@highlight text` or `/pattern/` | Box around text that is on screen. |
| `@pause 2` | Wait. |
| `@hide`, `@show` | Run steps without showing them. |
| `@wait "text"`, `@send text`, `@key enter` | Directly under a `$` line: answer a program that asks questions. |
| `@cwd dir`, `@env NAME=value`, `@timeout 60` | Where and how commands run. |
| `@title`, `@size 80x24`, `@theme name`, `@window mac\|plain\|none` | The look. The default theme follows light and dark mode. Keep it unless asked. |
| `@replace "text" "new"` | Show something else in place of a text. |
| `@volatile durations\|dates\|hashes\|/pattern/` | Parts of the output that may differ between runs. |

Options on the command line win over the tape: `--theme`, `--cols`, `--static` (a still picture), `--split` (separate light and dark files), `-o file`.

## Check that demos are still true

```bash
npx --yes github:aijacob/nogif check --json
```

This runs every `.tape` under the current folder again and compares what the commands print with what each SVG shows. Exit code 1 means at least one is `stale` or `missing`. Each result has `status` and `reason`. Run it without `--json` to see the lines that changed.

When a demo is stale, find out why before you touch it:

- The output changed on purpose (a new flag, a new message): run `npx --yes github:aijacob/nogif check --update` and commit the new SVG with the change that caused it.
- Only timings, dates or ids differ: add `@volatile durations` (or `dates`, `hashes`, a `/pattern/`) to the tape, then update.
- The command now fails or prints something wrong: that is a bug the check just caught. Tell the user. Never update a demo to hide it.

Run the check before opening a pull request in a repository that has tapes.

## Other inputs

```bash
some-command --color=always | npx --yes github:aijacob/nogif - -o output.svg   # still picture of output
npx --yes github:aijacob/nogif session.cast                                    # asciinema recording to SVG
```

## Limits

- On Windows, and where Python 3 is missing, commands run without a real terminal: full-screen programs do not work and some spinners will not move. The JSON field `realTerminal` says which happened.
- Home folder paths and things that look like keys are hidden by default. That is a safety net. Before committing a demo, read what it shows.
- A file ending in `.tape` that starts with `Output`, `Set` or `Type` belongs to VHS, a different tool. Leave it alone.
