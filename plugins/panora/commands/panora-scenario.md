---

description: Add a scenario to the Panora map (what happens, in order, for one request or flow) and draw its sequence diagram
argument-hint: "<entry point, endpoint, test or trace> [map root, default docs/map/panora.yaml]"
---

# panora-scenario: one path through the system, in order

Add a scenario to the map with the `panora` skill.

User arguments: $ARGUMENTS

The first argument names the path: an endpoint (`POST /orders`), a handler, a test, or a trace
the user pasted. The second, if given, is the map's root file; the default is
`docs/map/panora.yaml`. Without a map, say so and offer `/panora-map`.

## Steps

1. Read `"${CLAUDE_PLUGIN_ROOT}/scripts/panora" --llm-help`, and the scenario parts of
   `docs guide` (tags and scenarios) and `docs recipes` (request sequence, events).
2. Follow the path in the code from the entry point: each call, message, read and write, in
   order. Prefer a trace or an integration test when one exists: they show the real order.
3. Write it as a tag below `scenario` with `steps`. Join the most specific nodes of the map;
   add a node only when the map lacks one the path needs. Give `returns` to the calls whose
   answer matters, `async: true` to every message, and blocks for loops, options, parallel
   calls and outcomes. Name the tag for what happens (`scenario/place-order`) and say it in
   full in `label`.
4. Add a perspective with `tags: [scenario/<name>]` and `sequence: true`.
5. Compile until clean, then draw it:
   `"${CLAUDE_PLUGIN_ROOT}/scripts/panora" sequence <root> --tag=scenario/<name> --out=out/panora/<name>.svg`.
   Compare the picture with the code: the order, the returns, the async steps.
6. Report the scenario's steps in one line each, where the SVG is, and anything you could not
   confirm.
