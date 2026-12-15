# Out-of-scope findings

This repository logs out-of-scope findings in `TODO.yaml` with [offscope](https://github.com/regoczy/offscope).
A bug or improvement outside your current task is not fixed on the spot and not dropped: log it with `offscope add` and tell the user.
Fixing an entry means `offscope resolve <id>` in the same change.

If the session started with a message from offscope, run the CLI as that message says.
Without one, run it as `npx --yes offscope <command>`; `npx --yes offscope guide` prints the full convention.

The offscope plugin for Claude Code is optional: it checks `TODO.yaml` after every edit and names the open entries of a file when it is touched.
Install: `claude plugin install offscope@offscope`.
Not wanted: set `"offscope@offscope"` to `false` under `enabledPlugins` in `.claude/settings.local.json` (do not uninstall it: that edits the settings everyone shares).
