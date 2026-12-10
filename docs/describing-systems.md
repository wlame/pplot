# Describing real systems with pplot

This document is a method for building a pplot map of a real system: a codebase, a
deployment, a data platform, an organisation. It is written for coding agents and for people
who work like them: it says what to read, what to write, in which order, and how to check
the result.

- [guide.md](guide.md) defines every field of the format. Read it first.
- [recipes.md](recipes.md) has one recipe per kind of diagram, each with a complete example.
- This document says how to get from a real system to a map: where the facts come from, how
  to plan the map, and how each common kind of system is best described.

One rule comes before all others: **a map states only what you can point at.** Every node
and every link comes from a source that you read: a file, a manifest, a contract, a trace, a
person's written statement. A map that guesses is worse than no map, because readers trust
it.

## 1. Plan before you write

Write a short plan first, as text, before any YAML. It decides everything else, and it is
cheap to change. Use this form:

```text
Purpose:   A new engineer understands which service owns which data and how an order flows.
Reader:    Backend engineers who join the team.
Questions: 1. Which services exist and who owns them?
           2. Which service owns which tables?
           3. What happens when a customer places an order?
           4. Which messages go through the broker?
Tree:      shop (area) > service | database | queue > module | table | topic > border classes
Links:     calls, publishes, consumes, reads, writes
Tags:      team/..., tech/..., scenario/...
Scenarios: scenario/place-order, scenario/cancel-order
Views:     Overview; Placing an order (sequence); Data (reads, writes); Messaging
Sources:   docker-compose.yml, services/*/src, db/migrations, CODEOWNERS, traces of /orders
Out:       Helpers, generated code, tests, frontend (a separate map).
```

Each line has a job:

- **Purpose and reader** decide the depth. A map for operators stops at hosts and ports; a
  map for new developers goes down to the classes at the border of each service.
- **Questions** become tags, scenarios and perspectives (guide, section 7). Every question
  should be answerable with one click: a perspective, a tag, or a search.
- **Tree** is the containment: what is inside what. It is the only structure that is always
  visible, so it must match how the reader thinks about the system (guide, section 4).
- **Links** is a small, fixed set of link kinds. Decide it before you start, and do not add
  kinds while writing.
- **Out** keeps the map focused. Say what is left out, so that nobody adds it later by habit.

## 2. Where the facts come from

The table lists common sources and what each one gives. Use the strongest source available
for each fact; when two sources disagree, trust the one that runs (a manifest or a trace)
over the one that describes (a README or a diagram).

| Source                                                      | Gives                                                                | Map fields                                            |
| ----------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------- |
| Repository layout, workspace and build files                | The units that are built and deployed: services, packages, modules   | top-level and second-level nodes, `kind`              |
| `docker-compose.yml`, Kubernetes manifests, Helm, Terraform | Running services, databases, brokers, hosts, networks, ports         | nodes `service`, `database`, `queue`, `host`, `port`  |
| OpenAPI, gRPC `.proto`, GraphQL schema, AsyncAPI            | Endpoints and messages, their names and payloads                     | endpoint nodes, link `label`, `protocol`, `payload`   |
| HTTP clients, generated stubs, SDK calls in code            | Who calls whom, synchronously                                        | links `calls`                                         |
| Producer and listener code, broker configuration            | Topics and queues, who sends and who receives                        | `topic` nodes, links `publishes`, `consumes`, `async` |
| Database migrations, ORM entities, `CREATE TABLE`           | Tables, columns, foreign keys                                        | `table` nodes, `fields`, links `references`           |
| Repository and DAO classes, SQL in code                     | Who reads and writes which table                                     | links `reads`, `writes`                               |
| Import statements, dependency graphs of the build tool      | Which module uses which                                              | links `imports`, `uses`                               |
| `CODEOWNERS`, team pages, service catalogues                | Who owns what                                                        | `owner`, tags `team/...`                              |
| CI results, monitoring, SLO dashboards, alert rules         | How things are doing                                                 | `status`, `bar` with labelled parts, `stats`, `badge` |
| Distributed traces (OpenTelemetry, Jaeger, Zipkin)          | The real order of calls for one request, what returns, what is async | scenario `steps`, `returns`, `async`, blocks          |
| Integration and end-to-end tests                            | The paths that matter, in order                                      | scenarios                                             |
| README files, ADRs, design documents                        | What a part is for, why it exists                                    | `summary`, `doc`                                      |
| Runbooks, dashboards, repository pages                      | Where to go next                                                     | `url` of a node, `url` of an owner                    |

Record the source of anything that is not obvious. Write it for people in `doc` (for a node)
or `description` (for a link), and for tools in `meta` (`meta: { source: db/V12__orders.sql }`).
A reader who doubts a link can then check it.

## 3. The workflow

Work in this order. Each step ends with a check; do not go on while a check fails.

1. **Inventory.** List the units of the top level from the build and deployment files: 3 to
   12 of them. More than 12 means a level is missing: group them into areas (by domain, by
   team, by layer). _Check:_ every running process and every data store of the deployment is
   in the list, or in "Out".
2. **Skeleton.** Write the root file with the top level and one included file per large unit
   (section 4). Give each node a `kind` and a one-line `summary`. _Check:_ `just pplot
   compile` runs with no problems, and `just html` shows a first screen that the reader
   understands.
3. **Inside each unit.** Fill each container to the depth of the purpose: modules or layers,
   then the classes or endpoints at the border. Leave out helpers, generated code and tests.
   _Check:_ no container has more than about 12 children; split a larger one into groups.
4. **Data and messaging.** Add each database with its tables (and `fields` where the reader
   needs them), and each broker with its topics. _Check:_ every table is inside its database,
   not inside the service that uses it.
5. **Links, one source at a time.** Go through the sources of section 2 one by one: client
   calls, then messages, then data access, then imports. Each link joins the most specific
   nodes you know (a class and a table, not two services). _Check:_ each link kind comes from
   the plan; no link joins a node and its own ancestor.
6. **Tags.** Add the tags of the questions: owners, technology, zones. Group them by question
   at the top level (`team/...`, `tech/...`). _Check:_ each top-level tag group answers one
   question of the plan.
7. **Scenarios.** For each path the reader must know, write a tag with `steps` in the order
   of a real trace or test. Give `returns` to the calls whose answer matters, `async: true`
   to every message, and blocks for loops, options, parallel calls and outcomes.
   _Check:_ `just pplot sequence <root> --tag=scenario/<name>` gives a picture that matches
   the trace.
8. **Perspectives.** One "Overview", one per scenario (with `sequence: true` when the order
   is the point), one per question that needs a filter ("Data": `only: [reads, writes]`).
   _Check:_ each question of the plan is one perspective or one tag away.
9. **Indications.** Add `status`, `owner`, `bar`, `stats` only when a source gives them, and
   say the source in `doc`. A status that nobody updates is wrong within a week.
10. **Compile clean.** No errors and no warnings. Put the schema line at the top of every
    file (guide, section 2) and fix every mistake the editor marks.
11. **Read it as the reader.** Open the page (`just html`), start at the overview, and open
    each level. Ask at each level: is it clear what I see? Does each container open to
    something meaningful? Are the arrows readable? Then run the checklist (guide, section 13).

## 4. Files of a large map

A map of a real system is several files. The compiler joins them (guide, section 3).

```text
architecture/
  pplot.yaml              # title, kinds, top level, include list, perspectives, config
  services/
    orders.yaml            # one file per service, included under its node
    billing.yaml
  data.yaml                # databases and brokers with their tables and topics
  scenarios.yaml           # tags with steps; included without "under"
```

```yaml
# pplot.yaml
pplot: 1
title: Shop
nodes:
  - { id: shop, kind: area, summary: Sells products and ships orders. }
include:
  - { file: services/orders.yaml, under: shop }
  - { file: services/billing.yaml, under: shop }
  - { file: data.yaml, under: shop }
  - scenarios.yaml
```

- **Ids inside an included file are local.** In `services/orders.yaml` under `shop`, the
  node `orders` becomes `shop/orders`. A link in that file to `orders/OrderController`
  means `shop/orders/OrderController`; a link to a node elsewhere starts with "/"
  (`/shop/billing/ChargeHandler`).
- **Tags are one tree for the whole map.** A file's mount point does not change tag names.
  Steps of a scenario are links, so their ends follow the file's mount point like all links.
  A scenarios file included without `under` uses full ids.
- **One owner per file.** Split files so that one team keeps one file current. A file per
  service matches how services change.
- **Ids are the real names** of the things: the service name of the deployment, the class
  name, the table name. Use `label` for a shorter title and `doc` for the full name.

## 5. Proposals for common kinds of systems

Each proposal gives the tree, the link kinds, the questions it answers, and the views to
offer. The recipes give complete examples of the techniques.

### Microservices with HTTP or gRPC

- **Tree:** domain areas → services → layers (`api`, `domain`, `persistence`) → border
  classes (controllers, clients, repositories); databases with tables beside the services.
- **Links:** `calls` (with `protocol: HTTP` or `gRPC` and the endpoint as `label`), `reads`,
  `writes`. Put the request shape in `payload` for the calls a reader will debug.
- **Tags:** `team/...`, `tech/...`, `zone/public` for what faces the internet.
- **Scenarios:** the 2 to 5 requests that matter most, from the API gateway down.
- **Views:** Overview; one sequence per scenario; Data. Recipes 1 and 4.

### Event-driven system

- **Tree:** as for microservices, plus each broker as a `queue` with its topics as children.
- **Links:** always two links through the topic: `publishes` from the producer to the topic,
  `consumes` from the topic to the consumer. Never a link from producer to consumer: it
  hides the topic, which is where messages are lost, replayed and monitored.
- **Scenarios:** every message step has `async: true`. Use a `parallel` block for consumers
  that react to the same event, and an `alternative` block for compensation in a saga.
- **Views:** Messaging (`only: [publishes, consumes]`, focus on the broker). Recipe 8.

### Modular monolith or a single codebase

- **Tree:** the application → its modules (bounded contexts or top-level packages) → layers
  → classes. Treat a module like a service: it has a public surface and an inside.
- **Links:** `calls` between modules at the classes that cross the border; `imports` for
  the dependency view; `reads` and `writes` to tables.
- **Questions:** which module depends on which, and where the rules of the architecture are
  broken. Tag the classes that break a rule (`smell/cycle`, `smell/layer-violation`).
- **Views:** Dependencies (`only: [imports]`); Overview. Recipes 2 and 7.

### Frontend application

- **Tree:** the application → routes or pages → feature components → shared components;
  state stores and API clients as their own containers.
- **Links:** `renders` (page to component), `uses` (component to store), `calls` (client to
  backend endpoint). Link to the backend map with the node's `url` rather than copying it.
- **Scenarios:** the user journeys: a step per user action, rendering and calls in order.

### Data platform, ETL and analytics

- **Tree:** sources → ingestion jobs → storage layers (raw, cleaned, curated) → consumers
  (dashboards, models, exports). Put the stages in one container with `lane` per stage
  (`layout: { lanes: [Sources, Ingest, Raw, Curated, Serve] }`): the reader sees the flow
  from the left to the right. Add `flow: forward`, so that a link against the flow is
  reported, and give a step's outgoing links their `when` when the data goes one way or
  another (recipe 13).
- **Links:** `flows` for every movement of data, in its direction: from a dataset to the
  job that reads it, and from the job to the dataset it writes. Give each dataset its
  `fields` when the columns matter.
- **Indications:** `status` from the job scheduler, `stats` with row counts or freshness.
- **Views:** one perspective per important dataset with `focus`. Recipe 3.

### Infrastructure and deployment

- **Tree:** cloud account or site → region → network → subnet → host or cluster → process
  → port. Kubernetes: cluster → namespace → workload → container → port.
- **Links:** `connects` (port to port, with `protocol`), `routes` (load balancer to
  workload). Tag by environment (`env/prod`) only when one map shows several.
- **Questions:** what is exposed, what talks across zones. Recipe 6.

### Library or SDK

- **Tree:** the package → public modules → public classes and functions; the internals in
  one container per module, marked with `tags: [internal]`.
- **Links:** `calls` and `imports`; `extends` and `implements` for type hierarchies.
- **Questions:** what is the public surface, what changes when an internal part changes.
- **Views:** Public API (tag `public` in focus). Recipes 2 and 7.

### Machine learning system

- **Tree:** data sources → feature pipelines → training → model registry → serving →
  monitoring, as lanes of one container.
- **Links:** `flows` for data, in its direction (dataset to job, job to dataset);
  `produces` from training to a model version; `serves` from serving to its clients.
- **Scenarios:** "train a model" and "serve a prediction", the second with `returns`.

### Ownership and health of a whole platform

- **Tree:** the platform's areas → services, as in the architecture map; or teams → their
  services when the map is for managers.
- **Indications:** `owner` on every service, `status` from monitoring, a `bar` of test or
  alert results with a `label` per part, `badge` for the version.
- **Questions:** who to call, what is broken. Recipe 9.

### A system in its context (C4)

- **Tree:** the C4 levels are zoom levels: the system and its users and neighbours at the
  top, containers inside the system, components inside them. One map, not four.
- **Links:** `uses` at the edges of the system, written between the most specific nodes.
- **Questions:** what the system is for and what it depends on, before any detail.
  Recipe 12.

### Lifecycle of an entity

- **Tree:** the entity → its states; **links:** `transition` with the event as `label`.
  Recipe 11.

### CI/CD pipeline

- **Tree:** the pipeline → stages as lanes (`layout: { lanes: [Build, Test, Package,
  Deploy] }`) → jobs; artifacts (images, packages, reports) as nodes of their own; the
  environments it deploys to as `area` nodes.
- **Links:** `flows` from a job to the artifact it makes and from the artifact to the job
  that uses it; `deploys` from a deploy job to an environment.
- **Indications:** `status` of the last run per job, `stats` with durations.
- **Questions:** what a change goes through before production, where it waits. Recipe 3
  shows the same technique for data.

### A change or a migration

- **Tree:** the system as it is.
- **Tags:** `change/current`, `change/target`, `change/removed` on nodes and links; the
  links of the target state are written too, tagged `change/target`.
- **Views:** "Today" (tag `change/current`), "After the change" (tag `change/target`).
  Recipe 10.

## 6. Size and depth

- **3 to 12 children per container.** Fewer than 3 means the level adds nothing; more than
  12 means a grouping level is missing.
- **Depth follows the purpose,** not the code. Most architecture maps stop at the classes
  at the border of a service; a call graph goes down to functions.
- **Several maps are better than one map for every reader.** An architecture map, a data
  model and an infrastructure map can be separate files. Connect them with the `url` of the
  nodes that appear in both, pointing at the other map's page.
- **Weights:** leave them out. A container's size follows its content. Write `weight` only
  to make something stand out on purpose.

## 7. Keeping a map current

- **Generate what can be generated.** Tables from migrations, topics from broker
  configuration, services from manifests: a script that writes one included file per source
  keeps those parts exact. Write by hand only what needs judgement: the tree above the
  units, summaries, scenarios and perspectives.
- **Keep ids stable.** Ids are the real names, so they change only when the system changes.
  The layout breaks ties by written order: keep the order of nodes stable as well.
- **Review the map with the code.** When a change adds a service, a topic or a table, the
  same change updates its file. The compiler's warnings (unknown fields, unknown link ends)
  find most mistakes.
- **Check scenarios against traces** from time to time. They are the first part to go
  stale.

## 8. Instructions to give an agent

Use these as starting points. Replace the parts in angle brackets.

**Map a repository.**

```text
Build a pplot map of <repository> for <reader>, so that they can <purpose>.
Read docs/guide.md, docs/recipes.md and docs/describing-systems.md first.
1. Write the map plan of section 1 of describing-systems.md and show it to me.
2. Then follow the workflow of section 3, using only facts from the repository.
   Put the source of each non-obvious link in its description.
3. Compile with `just pplot compile <root> --out=out/map.json` until there are no
   errors and no warnings, then make the page with `just html <root>`.
4. Report what you left out and which facts you could not confirm.
```

**Add a scenario from a trace.**

```text
Add the scenario "<name>" to the map in <folder>, from this trace: <trace or test>.
Write it as a tag below "scenario" with steps in the order of the trace. Give returns to
the calls whose answer the next step needs, async: true to every message, and blocks for
loops, options, parallel calls and outcomes. Check it with
`just pplot sequence <root> --tag=scenario/<name>`.
```

**Review a map.**

```text
Review the map in <folder> against docs/guide.md section 13 and the code in <repository>.
List links that you cannot find in the code, nodes that are missing, containers with more
than 12 children, and questions of the map's purpose that no perspective answers.
```

## 9. Mistakes to avoid

- **Drawing the slide, not the system.** Copying a whiteboard diagram brings its mistakes.
  Use it to find names, then confirm each part in a source.
- **One giant container** ("services", "shared", "misc"). Group by domain or by team.
- **Links between the wrong levels.** A link from service to service when the class and the
  table are known says less and merges with other links.
- **A producer linked to its consumer.** Messages go through the topic: two links.
- **Every link in a scenario.** A scenario is the path of one request, 4 to 12 steps; the
  rest of the map shows everything else.
- **Statuses and owners without a source.** They look authoritative and go stale silently.
- **Many link kinds.** Five to eight kinds is enough for any map; more makes the map key
  useless.
- **Ids made up for the map.** Readers search for the real names.
