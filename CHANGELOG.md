# Changelog

## Unreleased

- The licence is now Apache 2.0 instead of MIT, with a NOTICE file that credits Athul Iyju Jacob. Versions already released stay under MIT.
- More private details are hidden by default: Stripe, GitLab, Hugging Face, SendGrid and Google client keys, temporary AWS keys, Slack app tokens and webhook addresses, passwords inside addresses, and the key in an `Authorization` header.

## 1.0.0

The first release runs commands, or a tape, and writes an animated SVG that plays in a README. It needs no screen recorder, video encoder or browser, and it has no dependencies.

- `nogif check` fails when a demo no longer matches what its commands print, and `--update` redoes it. `@volatile` marks the parts that may change.
- Tapes: captions, highlights, pauses, hidden set-up steps, and answers typed into programs that ask questions.
- One file follows light and dark mode. Twelve themes, three light and dark pairs, and your own palette.
- Still pictures with `--static`, or from piped output. Reads and writes asciinema recordings.
- Home folder paths and things that look like keys are hidden by default.
- A GitHub Action, an agent skill, a `--json` summary and a small library with types.
