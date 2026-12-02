---

name: panora
description: This skill should be used when the user asks to "map this repository", "draw the architecture", "show how the services talk", "make a diagram of the system", "visualize the codebase", "show what happens when <request>", "draw a sequence diagram", "show the data flow", "document the system as a map", "make a panora map", "update the map", or "check the map against the code". It explains how to build, extend, review and update Panora maps (zoomable maps of a system, with scenarios that also show as sequence diagrams) from the code of the current repository, using the panora command in Docker.
---

# Panora maps of a repository

Panora shows a system as one zoomable map: nested items (services, modules, tables, hosts)
with links between them. A map is a set of YAML files that the `panora` command checks and
compiles into one self-contained HTML page. A scenario (numbered steps) also shows as a
sequence diagram. You write the YAML from what you read in the repository; the command checks
it and draws it.

## Running the command

Run it through the wrapper of this plugin, from the root of the repository, with paths
relative to the root:

```bash
"${CLAUDE_PLUGIN_ROOT}/scripts/panora" --llm-help
```

The wrapper runs the image `ghcr.io/wlame/panora:1` in Docker; only the current folder is
visible inside it. (The wrapper is `scripts/panora` in the plugin's folder, two levels
above this skill's folder, if `${CLAUDE_PLUGIN_ROOT}` is not set.) The user may need to approve the command the first time. If Docker is
missing, say so and stop: there is no other way to run it.

## Read before you write

The command carries the documents of its own version. Read them from it, not from memory:

1. `panora --llm-help`: commands with correct and wrong examples, every field, an example map
   and the common mistakes. Always read this first.
2. `panora docs method`: how to plan a map of a real system, where each fact comes from, the
   workflow, and proposals per kind of system.
3. `panora docs recipes`: one recipe per kind of diagram, each with a complete map. Read the
   recipe that matches the request.
4. `panora docs guide`: the full reference of the format, when a detail is unclear.

## Rules that matter most

- **Only what you can point at.** Every node and link comes from something in the repository:
  a manifest, a client call, a listener, a migration, an import. Never guess. Put the source
  of a link that is not obvious in its `description`.
- **Plan first.** Write the plan of `panora docs method` (purpose, reader, questions, tree,
  link kinds, scenarios, perspectives, sources, what is left out) and show it to the user
  before writing files, unless the user asked you not to.
- **The tree is what the reader sees.** 3 to 12 children per container; ids are the real names.
- **Messages through a broker are two links** (producer to topic, topic to consumer); every
  message step of a scenario has `async: true`; a response is `returns` on the call.
- **Compile clean.** No errors and no warnings. Start every file with the schema line from
  `panora --llm-help`.

## Where the files go

Unless the user says otherwise:

- the map's YAML files in `docs/map/` (root file `docs/map/panora.yaml`, one file per large
  unit in `docs/map/services/` or similar);
- generated output in `out/panora/` (`map.json`, `map.html`, one `<scenario>.svg` per
  scenario). Suggest adding `out/` to `.gitignore` if it is not ignored yet.

## The loop

```bash
"${CLAUDE_PLUGIN_ROOT}/scripts/panora" compile docs/map/panora.yaml --out=out/panora/map.json --html=out/panora/map.html
"${CLAUDE_PLUGIN_ROOT}/scripts/panora" sequence docs/map/panora.yaml --tag=scenario/<name> --out=out/panora/<name>.svg
```

Compile after each step and fix every problem before the next one. Draw each scenario and
compare it with the code or the trace it came from. A problem in a file you have just written
that you cannot find in the file may be Docker on macOS showing the file's older version for
a moment: run the command again.

## Report

When done, tell the user: where the page is (`out/panora/map.html`, open it in a browser), the
perspectives it offers, what you left out, and every fact you could not confirm.

## Workflows

The plugin's commands run these workflows step by step: `/panora-map` (a new map),
`/panora-scenario` (a scenario as a sequence), `/panora-review` (check a map against the code,
read-only) and `/panora-update` (bring a map up to date after changes).
