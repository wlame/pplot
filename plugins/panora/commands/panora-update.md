---

description: Bring the Panora map up to date with the code — after a pull request, a branch, or a list of changes
argument-hint: "[git range or branch, default: changes since the map was last changed] [map root]"
---

# panora-update: change the map with the code

Update the map with the `panora` skill. Change only what the code change requires.

User arguments: $ARGUMENTS

The first argument, if given, is a git range or a branch (`main..HEAD`, `feature/x`). Without
it, use the commits since the last commit that changed the map's folder
(`git log -1 --format=%H -- docs/map`). The second, if given, is the root file; the default is
`docs/map/panora.yaml`.

## Steps

1. Read `"${CLAUDE_PLUGIN_ROOT}/scripts/panora" --llm-help`.
2. Read the diff of the range. List what it changes that the map shows: services, modules,
   endpoints, topics, tables, calls, messages, reads and writes, owners.
3. Change the files that hold those parts, and nothing else: keep ids, order and wording of
   everything that did not change, so that the map's diff is easy to review.
4. Follow each scenario that passes through a changed part, and update its steps.
5. Compile until clean; redraw the scenarios that changed.
6. Report the changes to the map, one line each, with the code change that caused it, and
   anything you could not confirm.
