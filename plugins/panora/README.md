# Panora plugin for Claude Code

Build, extend, review and update [Panora](https://github.com/wlame/panora) maps of your
repository from its code: architecture, scenarios as sequence diagrams, data flow and more,
compiled into one self-contained HTML page.

## Install

```text
/plugin marketplace add wlame/panora
/plugin install panora@panora
```

It needs Docker. The `panora` command runs from the image `ghcr.io/wlame/panora:1`; nothing
else is installed. Set `PANORA_IMAGE` to use another image (a pinned version such as
`ghcr.io/wlame/panora:1.2.0`, or `panora:local` built with `just image`).

## Use

Ask in your own words ("map this repository for new engineers", "show what happens on POST
/orders"): the `panora` skill takes over. Or run a workflow:

| Command                   | What it does                                                   |
| ------------------------- | -------------------------------------------------------------- |
| `/panora-map [purpose]`   | A new map: plan, files, compile, HTML page                     |
| `/panora-scenario <path>` | One request or flow as a scenario and a sequence diagram       |
| `/panora-review [root]`   | Checks the map against the code; read-only                     |
| `/panora-update [range]`  | Changes the map with the code after a pull request or a branch |

The map's sources go to `docs/map/`, the generated page and pictures to `out/panora/`.
