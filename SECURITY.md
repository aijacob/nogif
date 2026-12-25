# Security

**A tape runs commands on your machine, exactly like a shell script.** Read a tape before you run one you did not write, and treat a pull request that changes a tape the way you treat one that changes a build script. `nogif check` runs every tape it finds, so the same goes for CI.

**The SVG files nogif writes** contain no script, no links and nothing loaded from outside the file. Text from your terminal is escaped before it is written. If you find a way to make nogif write an SVG that runs code or fetches something, email aijacob@oldport.ae instead of opening an issue.

**A secret got through.** Redaction is a safety net: it hides your home folder path, common key formats, and values next to names such as `password` or `token`. It cannot know every secret. If a well-known key format is missed, open an issue with a made-up example of the same shape. Never paste a real key, because issues are public.

**A file makes nogif hang or crash.** If a `.cast` file, a tape or some terminal output does that in a way that could be abused, email aijacob@oldport.ae.
