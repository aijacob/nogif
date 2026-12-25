# Tapes

A tape is a short text file that says what your demo runs and how it should look. One instruction per line.

```
# A comment
@title my-tool
$ npm test
> A line that is only printed
@pause 2
```

```bash
nogif init         # writes a starter demo.tape
nogif demo.tape    # runs it and writes demo.svg next to it
```

Install the command with `npm install -g github:aijacob/nogif`, or put `npx github:aijacob/nogif` where these examples say `nogif`.

A tape runs commands on your machine, exactly like a shell script. Read a tape before you run one you did not write.

## The four kinds of line

| Line starts with | Meaning |
| --- | --- |
| `$` | A command. It is typed after a prompt, run for real, and whatever it prints is shown. |
| `>` | Text that is printed as if a program wrote it. Nothing is run. |
| `@` | A setting or an action. Everything below is one of these. |
| `#` | A comment. Empty lines are ignored too. |

A long command can continue on the next line with a backslash at the end:

```
$ curl -s https://example.test/api \
    | jq .name
```

Text after `>` and text in quotes may use `\e` (escape), `\x1b`, `\033`, `\t`, `\n` and `\u2714` style codes. So `> \e[32mdone\e[0m` prints a green "done".

Names are forgiving: `@font-size`, `@Font-Size` and `@font_size` are the same. A misspelt name is reported with its line number and the closest match.

## How commands run

- Each `$` line runs in its own shell, in the folder the tape is in. Change that with `@cwd` or `--cwd`.
- `cd some/folder` and `export NAME=value` on a line of their own are remembered for the commands after them. The value has to be written out: `export KEY=$OTHER` is not carried over. Other shell state, such as aliases and functions, is not carried from one line to the next either. When that matters, put the steps on one line: `$ source env.sh && my-tool`.
- On macOS and Linux a command runs inside a real terminal, so colours, spinners, progress bars and full-screen programs behave as they do for you. This needs Python 3, which those systems normally have. On Windows, or without Python, commands run without one: programs are asked for colour through the usual environment variables, and most give it, but full-screen programs will not work.
- The shell is `bash` when it exists, otherwise `sh`. On Windows it is `cmd`. Choose another with `@shell`.
- A command that fails still appears in the demo, exactly as it happened. nogif tells you its exit code.

## How time works

- Typing is simulated: about 55 ms a key with a slightly uneven rhythm. The rhythm depends only on the text, so the same tape types the same way every time.
- What a command prints keeps its real timing, except that any silence longer than one second is cut to one second (`@max-idle`). A build that takes two minutes does not make a two minute demo.
- After a command finishes, the next prompt appears at once, as in a real shell. nogif then waits long enough to read the output (0.8 to 3.2 seconds, depending on how much there is) before typing the next command. A `@pause` directly after a command replaces that wait.
- The last frame is held for 2.5 seconds (`@hold`) before the demo starts again.

## The look of the whole demo

These apply to the whole picture. Put them at the top.

| Instruction | Default | Meaning |
| --- | --- | --- |
| `@title text` | the project folder's name | Text in the title bar. |
| `@size 80x24` | `80xauto` | Width in characters and height in lines. `auto` makes the picture as tall as the output. |
| `@cols 80`, `@rows 24` | | The two halves of `@size`, on their own. |
| `@max-rows 30` | 30 | The tallest the picture may get when the height is `auto`. Longer output scrolls. |
| `@theme name` | `auto` | A theme. `auto` follows the reader's light or dark mode. Run `nogif themes` for the list. |
| `@window mac` | `mac` | `mac` (three dots and a title), `plain` (title only) or `none` (no bar). |
| `@font-size 14` | 14 | In pixels. The whole picture scales with it. |
| `@padding 16` | from the font size | Space around the text, in pixels. |
| `@cursor off` | on | Hide the cursor. |
| `@loop off` | on | Play once and stop on the last frame. |
| `@progress off` | on | Hide the thin line that shows how far the loop is. |
| `@hold 2.5` | 2.5 | Seconds the last frame stays. |
| `@end-prompt off` | on | Do not show a fresh prompt after the last command. |
| `@output path.svg` | next to the tape | Where the SVG is written, relative to the tape. |
| `@pty auto` | `auto` | `on` insists on a real terminal, `off` never uses one. |

## Pace and prompt

These take effect from the line they are on, so a tape can change them part of the way through.

| Instruction | Default | Meaning |
| --- | --- | --- |
| `@prompt "$ "` | `"$ "` | The prompt. Use quotes to keep the space at the end. |
| `@prompt-color magenta` | `magenta` | `black`, `red`, `green`, `yellow`, `blue`, `magenta`, `cyan`, `white`, their `bright-` versions, or `none`. |
| `@typing 55` | 55 | Milliseconds per key. `@typing instant` makes a command appear in one go. |
| `@speed 1` | 1 | Play what commands print faster (2) or slower (0.5). |
| `@max-idle 1` | 1 | The longest silence, in seconds, that is kept. |
| `@gap 1` | 1 | Empty lines between one command's output and the next prompt. |
| `@pause 2` | | Wait. Accepts `2`, `1.5s` or `500ms`, up to 120 seconds. |

## Guiding the viewer

| Instruction | Meaning |
| --- | --- |
| `@caption Some words` | Shows a caption in a band under the terminal. A caption written directly above a command appears as that command starts. It stays until the next caption. |
| `@caption off` | Removes the caption. |
| `@highlight text` | Draws a box around that text on screen, until the next line begins. Use `/pattern/` for a regular expression, and `/pattern/i` to ignore case. If the text is not on screen, nogif warns you. |
| `@clear` | Clears the screen. |
| `@type "git commit"` | Types text at a prompt without running it. |

## Running things

| Instruction | Meaning |
| --- | --- |
| `@hide` | From here on, commands run but nothing is shown. Use it for set-up and clean-up. |
| `@show` | Show things again. |
| `@cwd folder` | Run the commands that follow in this folder, relative to the tape. |
| `@env NAME=value` | Set an environment variable for the commands that follow. |
| `@shell zsh` | `bash`, `sh`, `zsh`, `fish`, `pwsh`, `powershell`, `cmd`, or a path. |
| `@timeout 60` | Stop a command that runs longer than this many seconds. |

If a hidden command fails, nogif says so and shows what it printed, because the demo after it is probably wrong.

## Programs that ask questions

These belong directly under the `$` line they talk to.

| Instruction | Meaning |
| --- | --- |
| `@wait "Project name:"` | Wait until this text appears. `/pattern/` works too. Gives up after 20 seconds. |
| `@send my-project` | Type this text into the program, one key at a time. |
| `@key enter` | Press a key: `enter`, `tab`, `space`, `esc`, `backspace`, `delete`, `up`, `down`, `left`, `right`, `home`, `end`, `pageup`, `pagedown`, `ctrl+c` and other `ctrl+` letters, or any single character. Several keys can share a line: `@key down down enter`. |
| `@sleep 0.5` | Wait while the program keeps running. |

```
$ npm init
@wait "package name:"
@send my-tool
@key enter
@wait "version:"
@key enter
```

Without a real terminal (Windows), the typed text is still shown, and it reaches the program when Enter is pressed.

## What is shown, and what is checked

| Instruction | Meaning |
| --- | --- |
| `@redact off` | Stop hiding private details. By default your home folder is shown as `~`, and things that look like keys or tokens are shown as dots. |
| `@replace "text" "new text"` | Show `new text` wherever `text` would appear. `@replace /pattern/ new` takes a regular expression, and `$1` in the new text stands for its first group. |
| `@volatile durations` | Tell `nogif check` that times such as `1.2s` and `340 ms` may differ from run to run. Also `dates` and `hashes`, or your own `/pattern/`. |

Redaction and `@replace` cover everything on screen, the commands as they are typed included. They never change what actually runs.

`@volatile` changes nothing in the picture. It only tells the check which parts of the output are allowed to change. See [Catch out of date demos in CI](../README.md#catch-out-of-date-demos-in-ci).

## A longer example

```
@title my-tool
@size 76x18
@theme auto

@hide
$ rm -rf tmp-demo && mkdir tmp-demo
@cwd tmp-demo
@show

@caption Start a new project
$ npx my-tool init
@wait "Name:"
@send demo
@key enter

@caption Then build it
$ npx my-tool build
@highlight /\d+ files/
@volatile durations
@pause 3

@hide
@cwd .
$ rm -rf tmp-demo
```

## Tapes from VHS

[VHS](https://github.com/charmbracelet/vhs) also keeps its scripts in `.tape` files, written differently (`Type "..."`, `Enter`, `Sleep`). nogif recognises them and says so instead of half-reading them, and `nogif check` skips them.
