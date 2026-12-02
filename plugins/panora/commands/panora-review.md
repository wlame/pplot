---

description: Check a Panora map against the code of this repository — read-only report of what is wrong, missing or stale
argument-hint: "[map root, default docs/map/panora.yaml]"
---

# panora-review: is the map still true?

Check the map against the repository with the `panora` skill. **Strictly read-only:** change no
file. Fixes are made by `/panora-update`.

User arguments: $ARGUMENTS

The argument, if given, is the map's root file; the default is `docs/map/panora.yaml`.

## Steps

1. Read `"${CLAUDE_PLUGIN_ROOT}/scripts/panora" --llm-help`; keep `docs guide` (section 13,
   the checklist) at hand.
2. Compile with `--out=out/panora/review.json` (only in `out/`, never next to the sources) and
   collect every error and warning.
3. Check the nodes: every service, database, broker and topic of the deployment files is in
   the map; no node names something that no longer exists.
4. Check the links: for each link, find its evidence in the code (the call, the listener, the
   query, the import). List the links without evidence.
5. Check the scenarios: follow each one in the code and compare the order, the returns and
   the async steps.
6. Check the map's quality with the checklist: containers with more than 12 children, nodes
   without a summary, statuses or owners without a source, questions that no perspective
   answers.
7. Report a list grouped by kind (compile problems, missing, stale, unconfirmed, quality),
   each with the file and the evidence, most important first. End with what `/panora-update`
   would change.
