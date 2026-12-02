---

description: Build a new Panora map of this repository, from a plan to a self-contained HTML page
argument-hint: "[purpose and reader, for example: new backend engineers, services and data]"
---

# panora-map: a new map of this repository

Build a Panora map of this repository with the `panora` skill. Follow the steps in order.

User arguments: $ARGUMENTS

Treat the arguments as the purpose and the reader of the map. Without them, ask the user one
question: who reads the map, and what must they understand from it?

## Steps

1. **Read the docs from the command:** `"${CLAUDE_PLUGIN_ROOT}/scripts/panora" --llm-help`,
   then `docs method`, then the recipe of `docs recipes` that fits the purpose.
2. **Survey the repository:** the layout, the build and workspace files, the deployment files
   (compose, Kubernetes, Terraform), API contracts, broker configuration, migrations,
   CODEOWNERS. Note which sources exist; they decide what the map can state.
3. **Write the plan** of `docs method` section 1 and show it to the user. Wait for an answer,
   unless the arguments say to go ahead without asking.
4. **Write the skeleton:** `docs/map/panora.yaml` with the top level and one included file per
   large unit. Compile.
5. **Fill each unit** to the depth of the purpose, then data and messaging, then links one
   source at a time (the workflow of `docs method` section 3). Compile after each unit.
   For a large repository, map units in parallel with one subagent per unit; give each the
   plan, its file, the rules of the `panora` skill, and the instruction to use only facts
   from its unit.
6. **Add tags, 2 to 5 scenarios and the perspectives** of the plan. Draw each scenario with
   `sequence` and compare it with the code.
7. **Compile clean** (no errors, no warnings) with `--out=out/panora/map.json
   --html=out/panora/map.html`.
8. **Report** as the `panora` skill says: the page, the perspectives, what was left out, and
   the facts that could not be confirmed.
