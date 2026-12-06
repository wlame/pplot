# pplot plugin for Claude Code

Build, extend, review and update [pplot](https://github.com/wlame/pplot) maps of your
repository from its code: architecture, scenarios as sequence diagrams, data flow and more,
compiled into one self-contained HTML page.

## Install

```text
/plugin marketplace add wlame/pplot
/plugin install pplot@pplot
```

It needs Docker. The `pplot` command runs from the image `ghcr.io/wlame/pplot:1`; nothing
else is installed. Set `PPLOT_IMAGE` to use another image (a pinned version such as
`ghcr.io/wlame/pplot:1.2.0`, or `pplot:local` built with `just image`).

## Use

Ask in your own words ("map this repository for new engineers", "show what happens on POST
/orders"): the `pplot` skill takes over. Or run a workflow:

| Command                  | What it does                                                   |
| ------------------------ | -------------------------------------------------------------- |
| `/pplot-map [purpose]`   | A new map: plan, files, compile, HTML page                     |
| `/pplot-scenario <path>` | One request or flow as a scenario and a sequence diagram       |
| `/pplot-review [root]`   | Checks the map against the code; read-only                     |
| `/pplot-update [range]`  | Changes the map with the code after a pull request or a branch |

The map's sources go to `docs/map/`, the generated page and pictures to `out/pplot/`.
