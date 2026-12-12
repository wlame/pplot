# pplot: recipes for common diagrams

Each recipe says how to describe one kind of diagram as a pplot map, starting from an
existing codebase. Read [guide.md](guide.md) first: it defines every field used here.
[describing-systems.md](describing-systems.md) says how to plan a map of a real system,
where the facts come from, and which recipes suit which kind of system.

One rule is the same in every recipe: **a map states only what you can point at in the
source.** For each recipe, "Evidence" lists where the facts come from.

A map can combine recipes. The usual combination is the architecture (recipe 1) as the tree,
with scenarios (recipe 4) and a data model (recipe 5) inside it. Then give the reader one
perspective per recipe (guide, section 7): "Overview", one per scenario with
`sequence: true`, and "Data" with `only: [reads, writes]`. Each view is then one click away.

| You want to show                        | Recipe | Tree is                            | Links are               |
| --------------------------------------- | ------ | ---------------------------------- | ----------------------- |
| Which services exist and how they talk  | 1      | system → service → module          | calls, reads, publishes |
| Which function calls which              | 2      | package → file or class → function | calls                   |
| Where data comes from and where it goes | 3      | stage → step, store → dataset      | flows, reads, writes    |
| What happens, in order, for one request | 4      | the tree of recipe 1               | numbered steps          |
| Tables and how they refer to each other | 5      | database → schema → table          | references              |
| Machines, networks and open ports       | 6      | site → network → host → port       | connects, routes        |
| How source folders depend on each other | 7      | repository → folder → file         | imports                 |
| Which events exist and who reacts       | 8      | the tree of recipe 1, with topics  | publishes, consumes     |
| Who owns what, and how it is doing      | 9      | area → service                     | calls                   |
| What a change or migration alters       | 10     | the system, plus what is added     | tagged current, target  |
| Which states a thing goes through       | 11     | entity → state, initial, final     | transition with events  |
| The system in its context, C4 style     | 12     | context → containers → components  | uses, calls             |
| Which data goes where, in which case    | 13     | flow → stage (lane) → step, store  | with `when` conditions  |
| A hierarchy: classes, teams, decisions  | 14     | container with `strategy: tree`    | extends, reports to     |

## 1. Service architecture

**Reader's question:** which parts exist, who owns which data, who talks to whom.

- **Tree:** system or domain (`area`) → `service`, `database`, `queue` → module or layer
  (`module`), `table`, `topic` → the classes at the border (controllers, handlers, clients,
  repositories).
- **Links:** `calls` (synchronous), `publishes` and `consumes` (through a topic), `reads`
  and `writes` (to a table), `uses` (a library or platform service). Set `protocol`.
- **Tags:** `team/…`, `tech/…`, `zone/…`.
- **Evidence:** deployment files (compose, Kubernetes, Terraform) for the services and
  stores; HTTP and gRPC client code for `calls`; producer and listener code for topics;
  repository classes, SQL and migrations for tables.
- **Views:** "Overview" first; "Data" with `only: [reads, writes]` and `focus` on the
  database; "Messaging" with `only: [publishes, consumes]`; one per scenario (recipe 4).
- **Many arrows:** when the overview is a web of lines, tag the links of each request path
  as a process (`process/checkout`) and start the map with `arrows: processes`. The reader
  sees the services first and asks for the arrows one process at a time (guide, section 7).
- **Layout:** the automatic flow is usually right. When the tiers matter more than the
  calls, give the system area lanes: `layout: { lanes: [Edge, Services, Data] }`.
- **Mistakes to avoid:** a link from service to service when you know the class and the
  table; a producer linked directly to a consumer; one giant "shared" container.

```yaml
pplot: 1
title: Service architecture
perspectives:
  - { id: overview, label: Overview, description: Every service and what connects them. }
  - { id: data, label: Data, only: [reads, writes], focus: shop/orders-db }
  - { id: messaging, label: Messaging, only: [publishes, consumes], focus: shop/broker }
nodes:
  - id: shop
    kind: area
    summary: Sells products and ships orders.
    children:
      - id: orders
        kind: service
        summary: Accepts orders.
        tags: [team/orders, tech/java]
        children:
          - { id: OrderController, kind: class }
          - { id: OrderRepository, kind: class }
      - id: billing
        kind: service
        summary: Charges customers.
        tags: [team/billing, tech/go]
        children:
          - { id: ChargeHandler, kind: class }
      - id: orders-db
        kind: database
        summary: PostgreSQL; owned by the orders service.
        children:
          - { id: orders, kind: table }
      - id: broker
        kind: queue
        label: Kafka
        summary: Carries the events between services.
        children:
          - { id: order-created, kind: topic }
links:
  - { from: shop/orders/OrderController, to: shop/orders/OrderRepository, kind: calls }
  - { from: shop/orders/OrderRepository, to: shop/orders-db/orders, kind: writes, protocol: JDBC }
  - {
      from: shop/orders/OrderController,
      to: shop/broker/order-created,
      kind: publishes,
      protocol: Kafka,
    }
  - {
      from: shop/broker/order-created,
      to: shop/billing/ChargeHandler,
      kind: consumes,
      protocol: Kafka,
    }
```

## 2. Call graph of classes and functions

**Reader's question:** when this function runs, what does it call, and what calls it.

- **Tree:** package or folder (`module`) → file or class (`file`, `class`) → `function`.
  For object-oriented code use class → method. Keep the real names as ids.
- **Links:** `calls` from the calling function to the called function. Add `creates` for
  constructor calls and `extends` or `implements` between classes only when the reader needs
  them; they are a different question, and the reader can switch kinds off in the map key.
- **Fields:** give a function its signature: `fields: { order: Order, returns: Receipt }`.
- **Weight of a link:** the number of call sites, when you know it. Heavier arrows are
  drawn first.
- **Scope:** a whole program has too many calls. Choose the entry points that matter and
  follow the calls 3 to 5 levels down. Leave out logging, getters and the standard library.
- **Evidence:** the language server ("find references", "call hierarchy") or a static
  analysis tool. Do not infer calls from names. Mark a call made through an interface or a
  callback in `description`, because the target is then a guess of the analysis.
- **Tags:** `entry` for entry points, `layer/web`, `layer/domain`, `layer/storage`.
- **Views:** one perspective per important entry point, with `focus` on it; "Calls only"
  with `hide: [creates, extends, implements]` when the map has those kinds. A scenario of
  the calls of one entry point, in order, also gives its sequence.
- **Layout:** calls make a flow. Give a package `layout: { direction: down }` when its
  calls read better from the top to the bottom.
- **Mistakes to avoid:** calls guessed from names; one node per overload (merge them into
  the method); logging, getters and library calls that hide the real path.

```yaml
pplot: 1
title: Call graph of the checkout
nodes:
  - id: checkout
    kind: module
    summary: Turns a basket into a paid order.
    children:
      - id: service.py
        kind: file
        children:
          - {
              id: place_order,
              kind: function,
              tags: [entry],
              fields: { basket: Basket, returns: Order },
            }
          - { id: price_basket, kind: function, fields: { basket: Basket, returns: Money } }
      - id: payment.py
        kind: file
        children:
          - { id: charge, kind: function, fields: { amount: Money, returns: Receipt } }
          - { id: retry, kind: function }
links:
  - { from: checkout/service.py/place_order, to: checkout/service.py/price_basket, kind: calls }
  - {
      from: checkout/service.py/place_order,
      to: checkout/payment.py/charge,
      kind: calls,
      weight: 2,
    }
  - {
      from: checkout/payment.py/charge,
      to: checkout/payment.py/retry,
      kind: calls,
      description: Called through the retry decorator.,
    }
```

## 3. Data flow

**Reader's question:** where does this data come from, what changes it, where does it end.

- **Tree:** two families of nodes side by side. Processing: pipeline or stage (`group`) →
  job or step (`service`, `function`). Storage: system (`database`, `queue`) → dataset
  (`table`, `topic`, `file`).
- **Links:** `flows`, always in the direction the data moves: from a dataset to the step
  that reads it, and from the step to the dataset it writes. In a data-flow map the arrows
  must form the path of the data, so that the layout becomes the flow from the left to the
  right. Do not use `reads` here: in the other recipes `reads` points from the code to the
  table, the opposite way, and the two directions in one map confuse the reader.
- **Label:** what moves ("orders of the day", "PII removed").
- **Fields:** the columns of each dataset. A step that changes the shape of the data is
  then visible by comparing the two cards.
- **Layout:** put the datasets and steps into lanes, one lane per stage: `Sources`,
  `Processing`, `Outputs`. The reader then sees at once how far along the path a dataset
  is. Without lanes, give the top container `layout: { direction: right }`.
- **Tags:** on the datasets: `pii`, `freshness/hourly`, `owner/…`. Never on the links: a
  tag on a link makes it a scenario (guide, section 7). One scenario per data product,
  with its steps from the source to the report, under `scenario/…`.
- **Views:** one perspective per important dataset with `focus` on it; "Personal data"
  with `tags: [pii]`.
- **Mistakes to avoid:** a step linked to a step with no dataset between them (the data
  has to be somewhere); `reads` and `writes` in a flow map; a pipeline drawn as one node.
- **Evidence:** job definitions (Airflow, dbt, Spark), SQL `FROM` and `INSERT INTO`,
  connector configuration.

```yaml
pplot: 1
title: Data flow of the sales report
nodes:
  - id: pipeline
    kind: area
    layout: { lanes: [Sources, Processing, Outputs] }
    children:
      - id: orders
        kind: table
        lane: Sources
        tags: [pii]
        fields: { id: uuid, customer_email: text, total: numeric }
      - id: clean
        kind: function
        lane: Processing
        summary: Removes personal data and test orders.
      - { id: orders_clean, kind: table, lane: Processing, fields: { id: uuid, total: numeric } }
      - { id: aggregate, kind: function, lane: Processing, summary: Sums the orders per day. }
      - { id: daily_sales, kind: table, lane: Outputs, fields: { day: date, total: numeric } }
      - { id: report.pdf, kind: file, lane: Outputs }
links:
  - { from: pipeline/orders, to: pipeline/clean, kind: flows, label: raw orders }
  - { from: pipeline/clean, to: pipeline/orders_clean, kind: flows, label: without email }
  - { from: pipeline/orders_clean, to: pipeline/aggregate, kind: flows }
  - { from: pipeline/aggregate, to: pipeline/daily_sales, kind: flows }
  - { from: pipeline/daily_sales, to: pipeline/report.pdf, kind: flows }
```

## 4. Request sequence

**Reader's question:** for this one request, what happens, in which order.

- **Tree:** do not build a new one. Use the architecture map (recipe 1). A sequence is a
  path through it.
- **Scenario:** one tag below `scenario`, with `steps` in the order of time. The reader
  picks it in the map key: its arrows are numbered, and the steps are listed in order.
- **A step joins the most specific nodes:** the controller, the topic, the table.
- **A response is not a step.** Write what comes back in the `returns` field of the call.
  The sequence view draws the return arrow at the right place by itself.
- **A message is marked** with `async: true`: a publish to a topic, a command to a queue.
  The sender does not wait for what the message starts.
- **Optional, repeated and parallel steps, and outcomes:** put them in a block inside
  `steps`: `block: optional`, `loop`, `parallel` or `alternative`. The sequence view draws a
  frame around them with the condition as its label.
- **A long failure path:** a separate scenario: `scenario/pay/declined`. It lies below the
  main one in the tag tree, and choosing `scenario/pay` shows all. Use an `alternative`
  block when each outcome is only a step or two.
- **Views:** a perspective per scenario with `tags: [scenario/…]` and `sequence: true`, so
  the reader opens the sequence with one click.
- **Evidence:** a trace of a real request, an integration test, or reading the handler
  code from the entry point.
- **Mistakes to avoid:** a response written as a step; a message without `async`; every
  call of the system in one scenario (keep 4 to 12 steps).

```yaml
pplot: 1
title: Request sequence
perspectives:
  - { id: pay, label: Customer pays, tags: [scenario/pay], sequence: true }
tags:
  - id: scenario
    label: Scenarios
    children:
      - id: pay
        label: Customer pays
        steps:
          - {
              from: web,
              to: api/PayController,
              kind: calls,
              protocol: HTTPS,
              label: POST /pay,
              returns: receipt,
            }
          - {
              from: api/PayController,
              to: bank,
              kind: calls,
              label: charge,
              returns: authorization code,
            }
          - { from: api/PayController, to: db/payments, kind: writes, label: INSERT }
          - {
              from: api/PayController,
              to: events/payment-made,
              kind: publishes,
              label: PaymentMade,
              async: true,
            }
          - { from: events/payment-made, to: mail, kind: consumes, label: send receipt }
          - block: optional
            label: the customer asked for an invoice
            steps:
              - { from: api/PayController, to: mail, kind: calls, label: send invoice }
        children:
          - id: declined
            label: The bank declines
            steps:
              - { from: api/PayController, to: mail, kind: calls, label: send "payment failed" }
nodes:
  - { id: web, kind: external }
  - { id: bank, kind: external }
  - { id: mail, kind: service }
  - id: api
    kind: service
    children:
      - { id: PayController, kind: class }
  - id: db
    kind: database
    children:
      - { id: payments, kind: table }
  - id: events
    kind: queue
    children:
      - { id: payment-made, kind: topic }
```

The reader sees a scenario in two ways. On the map, its arrows are numbered. As a sequence
("Show as a sequence" in the list of steps), each participant is a column and time goes
from the top to the bottom. It opens at the service level, where the classes and tables
are shown by their services. "More participants" shows the exact classes and tables, in a
box per service. In this example the bank's answer is drawn right after the charge. The
receipt goes back to the browser after the event is published, and before the mailer
handles it, because the publish is marked `async`. The invoice is in a frame named
"optional", with its condition in brackets.

## 5. Data model

**Reader's question:** which tables exist, what is in them, how they refer to each other.

- **Tree:** `database` → schema (a kind that extends `database` with `surface: tint`) →
  `table`. Views are a kind that extends `table`.
- **Fields:** the columns with their types. Mark keys in the type: `uuid PK`,
  `uuid FK orders`.
- **Links:** `references` from the table with the foreign key to the table it points at.
  `label` is the column. Columns are fields, not nodes, so a link ends at the table. Write
  the cardinality at the two ends: `fromEnd: "0..*"` (many rows refer), `toEnd: "1"` (to
  one row); the arrow shows them beside its ends.
- **Tags:** `domain/…`, `pii`, `retention/90d`.
- **Layout:** the references make a flow from the tables that refer to the tables they
  refer to. A schema without references is a grid in the written order: write the main
  tables first.
- **Views:** one perspective per domain (`tags: [domain/billing]`); "Personal data"
  (`tags: [pii]`).
- **Evidence:** migrations, the schema dump, ORM model classes.
- **Mistakes to avoid:** columns as nodes (they are `fields`); a link per column when one
  `references` link with the column as `label` says it; tables of several databases in one
  container.

```yaml
pplot: 1
title: Data model
kinds:
  schema: { extends: database, surface: tint }
nodes:
  - id: shop-db
    kind: database
    children:
      - id: sales
        kind: schema
        children:
          - { id: customers, kind: table, tags: [pii], fields: { id: uuid PK, email: text } }
          - {
              id: orders,
              kind: table,
              fields: { id: uuid PK, customer_id: uuid FK customers, total: numeric },
            }
          - {
              id: order_lines,
              kind: table,
              fields: { order_id: uuid FK orders, sku: text, quantity: int },
            }
links:
  - {
      from: shop-db/sales/orders,
      to: shop-db/sales/customers,
      kind: references,
      label: customer_id,
      fromEnd: "0..*",
      toEnd: "1",
    }
  - {
      from: shop-db/sales/order_lines,
      to: shop-db/sales/orders,
      kind: references,
      label: order_id,
      fromEnd: "1..*",
      toEnd: "1",
    }
```

## 6. Network and deployment

**Reader's question:** what runs where, and what can reach what.

- **Tree:** site, cloud account or region (`area`) → `network` (VPC, subnet, zone) →
  `host` (machine, cluster, load balancer) → `port` or the service that runs there.
- **Links:** `connects` (an allowed connection, from the client to the port), `routes`
  (a router or load balancer to its targets), `resolves` (DNS). Set `protocol` and put the
  port number in `label`.
- **Badge and stats:** the address, the instance size, the count of replicas.
- **Tags:** `zone/public`, `zone/private`, `env/prod`.
- **Layout:** lanes by zone inside a region (`layout: { lanes: [Public, Private, Data] }`)
  show at once what faces the internet.
- **Views:** "Public exposure" (`tags: [zone/public]`); one per environment when one map
  shows several.
- **Evidence:** Terraform, security groups and firewall rules, Kubernetes services and
  network policies, load-balancer configuration. A connection that no rule allows is not
  a link.
- **Software and machines in one map:** keep the software in its own tree and write what
  runs on a host as a copy: `{ id: orders, instanceOf: /shop/orders }` (guide, section 4).
  The copy takes the label, kind, subtitle and summary of the original, and the two panels lead to
  each other.
- **Mistakes to avoid:** connections copied from a diagram rather than from the rules; a
  port as a `field` when something connects to it (it must be a node to be a link end).

```yaml
pplot: 1
title: Network
nodes:
  - { id: internet, kind: external }
  - id: cloud
    kind: area
    children:
      - id: public
        kind: network
        tags: [zone/public]
        children:
          - { id: lb, kind: host, label: Load balancer, badge: 203.0.113.10 }
      - id: private
        kind: network
        tags: [zone/private]
        children:
          - id: app-1
            kind: host
            stats: { size: m5.large }
            children:
              - { id: "8080", kind: port }
          - id: db-1
            kind: host
            children:
              - { id: "5432", kind: port }
links:
  - { from: internet, to: cloud/public/lb, kind: connects, protocol: HTTPS, label: "443" }
  - { from: cloud/public/lb, to: cloud/private/app-1/8080, kind: routes, protocol: HTTP }
  - { from: cloud/private/app-1, to: cloud/private/db-1/5432, kind: connects, protocol: PostgreSQL }
```

## 7. Structure and dependencies of a codebase

**Reader's question:** how is the code organised, and which part depends on which.

- **Tree:** the folders as they are: repository (`area`) → `folder` → `file`. The file-type
  chips then show the languages at a glance. Stop at files; add classes only where needed.
- **Links:** `imports` from the importing file to the imported file. The viewer merges them
  into folder-to-folder arrows with counts, which is the dependency graph of the packages.
- **Badge and bar:** lines of code, test coverage, the share of files changed last month.
- **Leave out:** generated code, vendored dependencies, build output, lock files.
- **Tags:** `layer/…`, `owner/…`, `hotspot` for files that change often.
- **Views:** one perspective per layer (`tags: [layer/domain]`); "Hotspots" with
  `tags: [hotspot]`.
- **Layout:** folders keep the written order (alphabetical is fine); imports turn a folder
  of linked files into a flow.
- **Evidence:** the import statements, read by a parser or the language server.
- **Mistakes to avoid:** every file of a large repository (stop at the folders that matter
  and add files where the reader needs them); a `bar` without labels.

```yaml
pplot: 1
title: Codebase
nodes:
  - id: repo
    kind: area
    children:
      - id: src
        kind: folder
        children:
          - id: api
            kind: folder
            tags: [layer/web]
            children:
              - { id: routes.ts, kind: file, badge: 240 lines }
          - id: core
            kind: folder
            tags: [layer/domain]
            children:
              - { id: order.ts, kind: file }
              - { id: price.ts, kind: file, tags: [hotspot] }
      - { id: README.md, kind: file }
links:
  - { from: repo/src/api/routes.ts, to: repo/src/core/order.ts, kind: imports }
  - { from: repo/src/core/order.ts, to: repo/src/core/price.ts, kind: imports }
```

## 8. Event-driven system

**Reader's question:** which events exist, who sends and who reacts, and what happens when
something fails.

- **Tree:** the services as in recipe 1, and each broker as a `queue` with its topics as
  `topic` children. Put a consumer's handler class inside its service.
- **Links:** `publishes` from the producing class to the topic, `consumes` from the topic
  to the handler. Always both: the topic is where messages wait, fail and are replayed.
- **Scenarios:** one per business flow. Every message step has `async: true`. Consumers
  that react to the same event go into a `parallel` block, one branch each. A saga's
  compensation is an `alternative` block: one branch for success, one for failure.
- **Views:** "Messaging" with `only: [publishes, consumes]` and `focus` on the broker; one
  perspective per flow with `sequence: true`.
- **Look:** `linkKinds: { publishes: { line: dashed, head: open }, consumes: { line: dashed,
  head: open } }`, so that messages look different from calls at a glance.
- **Evidence:** producer calls (`send`, `publish`), listener annotations and subscriptions,
  the broker's topic configuration, AsyncAPI documents, traces that cross the broker.
- **Mistakes to avoid:** a link from producer to consumer; a message step without `async`
  (the sequence then shows the sender waiting for everything the message starts); one topic
  node for every event when the code uses one topic with several event types (model the
  topic, and name the event in the link's `label`).

```yaml
pplot: 1
title: Event-driven shop
tags:
  - id: flow
    label: Flows
    children:
      - id: order
        label: An order is placed
        steps:
          - {
              from: shop/orders/OrderService,
              to: shop/broker/order-events,
              kind: publishes,
              label: OrderPlaced,
              async: true,
            }
          - block: parallel
            branches:
              - steps:
                  - {
                      from: shop/broker/order-events,
                      to: shop/billing/OrderListener,
                      kind: consumes,
                      label: OrderPlaced,
                      async: true,
                    }
                  - {
                      from: shop/billing/OrderListener,
                      to: shop/broker/payment-events,
                      kind: publishes,
                      label: PaymentDone,
                      async: true,
                    }
              - steps:
                  - {
                      from: shop/broker/order-events,
                      to: shop/stock/OrderListener,
                      kind: consumes,
                      label: OrderPlaced,
                      async: true,
                    }
          - block: alternative
            branches:
              - label: payment done
                steps:
                  - {
                      from: shop/broker/payment-events,
                      to: shop/orders/PaymentListener,
                      kind: consumes,
                      label: PaymentDone,
                      async: true,
                    }
              - label: payment failed
                steps:
                  - {
                      from: shop/broker/payment-events,
                      to: shop/stock/PaymentListener,
                      kind: consumes,
                      label: PaymentFailed,
                      async: true,
                    }
perspectives:
  - { id: messaging, label: Messaging, only: [publishes, consumes], focus: shop/broker }
  - { id: order, label: An order is placed, tags: [flow/order], sequence: true }
nodes:
  - id: shop
    kind: area
    children:
      - id: orders
        kind: service
        children:
          - { id: OrderService, kind: class }
          - { id: PaymentListener, kind: class }
      - id: billing
        kind: service
        children:
          - { id: OrderListener, kind: class }
      - id: stock
        kind: service
        children:
          - { id: OrderListener, kind: class }
          - { id: PaymentListener, kind: class }
      - id: broker
        kind: queue
        label: Kafka
        children:
          - { id: order-events, kind: topic }
          - { id: payment-events, kind: topic }
```

## 9. Ownership and health

**Reader's question:** who owns each part, and how is each part doing right now.

- **Tree:** the architecture of recipe 1, kept shallow: areas → services and stores. For a
  map aimed at managers, teams → their services also works.
- **Indications:** `owner` on every service (`{ name, url }` with the team's page), `status`
  from monitoring, a `bar` of test or alert results with a `label` for every part, `badge`
  for the deployed version, `stats` for counts that the reader compares (endpoints, open
  incidents).
- **Tags:** `team/…` (the same names as the owners), `tier/critical` for what pages people.
- **Views:** one perspective per team (`tags: [team/payments]`), and "Critical" for the tier.
- **Evidence:** `CODEOWNERS` or a service catalogue for owners; the monitoring system for
  statuses; CI for bars; the deployment for versions. Write the source in `doc`, and
  regenerate these fields by script: by hand they go stale within days.
- **Mistakes to avoid:** a status without a source; a bar without labels (a reader cannot
  tell green from passed); an owner as free text that matches no tag.

```yaml
pplot: 1
title: Platform health
perspectives:
  - { id: payments, label: Payments team, tags: [team/payments] }
  - { id: critical, label: Critical services, tags: [tier/critical] }
nodes:
  - id: platform
    kind: area
    children:
      - id: checkout
        kind: service
        summary: Takes payments from customers.
        doc: Status from the monitoring system; bar from the last CI run of main.
        owner: { name: Payments team, url: "https://example.com/teams/payments" }
        status: ok
        badge: v4.2.0
        bar:
          - { value: 182, tone: teal, label: tests passed }
          - { value: 3, tone: amber, label: tests flaky }
        stats: { endpoints: 12, incidents: 0 }
        tags: [team/payments, tier/critical]
      - id: ledger
        kind: service
        summary: Books every payment.
        owner: { name: Payments team }
        status: warn
        badge: v1.9.3
        tags: [team/payments]
      - id: search
        kind: service
        summary: Finds products.
        owner: { name: Discovery team }
        status: error
        tags: [team/discovery, tier/critical]
links:
  - { from: platform/checkout, to: platform/ledger, kind: calls, protocol: gRPC }
```

## 10. A change or a migration

**Reader's question:** what changes, what stays, and what the system looks like afterwards.

- **Tree:** the system as it is, plus the nodes that the change adds.
- **Tags:** `change/current` on what exists today and will go, `change/target` on what the
  change adds, nothing on what stays. Tag links the same way: a link that the change removes
  is `change/current`, a new one `change/target`.
- **Views:** "Today" (`tags: [change/current]`) and "After the change"
  (`tags: [change/target]`), each keeping what stays visible through the dimming. A scenario
  of the new path shows the order of the new calls.
- **Evidence:** the design document or ADR of the change for the target; the code for today.
  Write the ADR's address in the `url` of the area that changes.
- **Mistakes to avoid:** two separate maps for before and after (the reader cannot compare
  them); tagging everything (only what changes needs a tag).

```yaml
pplot: 1
title: Moving payments out of the monolith
tags:
  - id: change
    label: Change
    children:
      - { id: current, label: Today, description: What exists today and goes away. }
      - { id: target, label: After the change, description: What the change adds. }
perspectives:
  - { id: today, label: Today, tags: [change/current] }
  - { id: after, label: After the change, tags: [change/target] }
nodes:
  - id: shop
    kind: area
    url: "https://example.com/adr/0042-payments-service"
    children:
      - id: monolith
        kind: service
        children:
          - { id: CheckoutController, kind: class }
          - { id: PaymentModule, kind: module, tags: [change/current] }
      - id: payments
        kind: service
        summary: The new payments service.
        tags: [change/target]
        children:
          - { id: PaymentApi, kind: class, tags: [change/target] }
      - { id: bank, kind: external }
links:
  - {
      from: shop/monolith/CheckoutController,
      to: shop/monolith/PaymentModule,
      kind: calls,
      tags: [change/current],
    }
  - { from: shop/monolith/PaymentModule, to: shop/bank, kind: calls, tags: [change/current] }
  - {
      from: shop/monolith/CheckoutController,
      to: shop/payments/PaymentApi,
      kind: calls,
      tags: [change/target],
    }
  - { from: shop/payments/PaymentApi, to: shop/bank, kind: calls, tags: [change/target] }
```

## 11. Lifecycle of an entity (a state machine)

**Reader's question:** which states can this thing be in, what moves it from one to the
next, and in which case.

- **Tree:** the entity as a container (for example the `Order` class or aggregate), with
  one child per state (`kind: state`), one `initial` where the machine starts, `final` for
  each end, and a `choice` where one event leads to different states. A state with states
  inside is a composite state: give it children. Parallel regions are lanes.
- **Links:** `kind: transition` from state to state, with `event` (what triggers it),
  `when` (the guard) and `action` (what it does). The arrow reads
  `pay [amount > 0] / reserve()`. A transition that stays in its state is a link from the
  state to itself, drawn as a loop. The reader can pick each guard in the map key.
- **Layout:** the transitions make a flow from the start to the ends. Write the states in
  the order of the usual path; that order breaks ties.
- **Tags:** a scenario for the usual path, with its transitions as steps, so the reader can
  follow it in order.
- **Evidence:** the enum of states and the methods that change it, a state-machine
  library's definition, the database column and the code that writes it.
- **Mistakes to avoid:** states as `fields` (transitions need nodes); one link per method
  when several methods cause the same transition; a state that no code ever sets; a guard
  written in `label` (it is then not a condition the reader can pick).

```yaml
pplot: 1
title: Lifecycle of an order
nodes:
  - id: Order
    kind: class
    summary: An order from approval pending to delivered or cancelled.
    children:
      - { id: start, kind: initial }
      - { id: APPROVAL_PENDING, kind: state }
      - { id: checked, kind: choice, label: paid? }
      - { id: APPROVED, kind: state }
      - { id: DELIVERED, kind: state }
      - { id: REJECTED, kind: state }
      - { id: CANCELLED, kind: state }
      - { id: end, kind: final }
links:
  - { from: Order/start, to: Order/APPROVAL_PENDING, kind: transition, event: create }
  - { from: Order/APPROVAL_PENDING, to: Order/checked, kind: transition, event: authorize }
  - {
      from: Order/checked,
      to: Order/APPROVED,
      kind: transition,
      when: authorized,
      action: notify(),
    }
  - { from: Order/checked, to: Order/REJECTED, kind: transition, when: declined }
  - {
      from: Order/APPROVED,
      to: Order/APPROVED,
      kind: transition,
      event: revise,
      action: recalculate(),
    }
  - { from: Order/APPROVED, to: Order/DELIVERED, kind: transition, event: deliver }
  - {
      from: Order/APPROVED,
      to: Order/CANCELLED,
      kind: transition,
      event: cancel,
      when: ticket not accepted,
    }
  - { from: Order/DELIVERED, to: Order/end, kind: transition }
  - { from: Order/REJECTED, to: Order/end, kind: transition }
  - { from: Order/CANCELLED, to: Order/end, kind: transition }
```

## 12. System context and the C4 levels

**Reader's question:** what is this system, who uses it, and which other systems does it
depend on; then, step by step, what is inside.

The C4 model describes a system at four levels: context, containers, components, code.
In pplot they are not four diagrams but four zoom levels of one map:

| C4 level   | pplot                                                             |
| ---------- | ----------------------------------------------------------------- |
| Context    | the top level: the system as one `area`, people and other systems |
| Containers | the children of the system: applications, databases, brokers      |
| Components | the children of a container: modules, controllers, repositories   |
| Code       | the children of a component: classes and functions, where needed  |

- **Tree:** at the top level, the system (`system`), the people who use it (`person`) and
  the external systems (`external`). Keep the top level to 3 to 8 nodes. Inside the system,
  C4's containers are `service`, `database` and `queue`; inside a container, its components
  are `module` and `class`. Put the technology in `subtitle` ("Java, Spring").
- **Links:** `uses` with a `label` that says what for ("places orders"). Draw the links
  between the most specific nodes you know: they are merged into context-level arrows at
  the top and split up again as the reader zooms in.
- **Summaries:** every node of the top two levels has one; it is what the reader reads at
  the context level.
- **Views:** "Context" (the overview), then perspectives for the questions of the
  containers level (recipe 1).
- **Deployment:** C4's deployment view is a second tree beside the system: an `area` per
  cloud or data centre, `host` nodes inside, and on them copies of the containers
  (`instanceOf: delivery/orders`). Draw the links of the running system between the
  copies.
- **Mistakes to avoid:** a separate map per C4 level (the zoom already is the levels);
  links drawn only at the context level, which then cannot split up when zooming in.

```yaml
pplot: 1
title: Food delivery, in context
nodes:
  - { id: customer, kind: person, summary: Orders food from restaurants. }
  - { id: courier, kind: person, summary: Picks up and delivers orders. }
  - id: delivery
    kind: system
    label: Food delivery system
    summary: Takes orders, passes them to restaurants and couriers, and charges customers.
    children:
      - {
          id: web,
          kind: service,
          subtitle: React,
          summary: The customer's web and mobile front end.,
        }
      - { id: orders, kind: service, summary: Takes and tracks orders. }
      - { id: dispatch, kind: service, summary: Assigns couriers. }
      - { id: orders-db, kind: database }
  - { id: payments, kind: external, label: Payment provider, summary: Charges cards. }
  - id: cloud
    kind: area
    label: Production
    children:
      - id: node-1
        kind: host
        children:
          - { id: orders, instanceOf: delivery/orders }
          - { id: dispatch, instanceOf: delivery/dispatch }
links:
  - { from: customer, to: delivery/web, kind: uses, label: places orders }
  - { from: courier, to: delivery/dispatch, kind: uses, label: accepts deliveries }
  - { from: delivery/web, to: delivery/orders, kind: calls, protocol: HTTP }
  - { from: delivery/orders, to: delivery/orders-db, kind: writes }
  - { from: delivery/orders, to: delivery/dispatch, kind: calls, protocol: gRPC }
  - { from: delivery/orders, to: payments, kind: uses, label: charges the customer }
```

## 13. Pipeline with conditions

**Reader's question:** which data goes where, in which case; who writes where under which
condition.

- **Tree:** one container for the flow, its stages as lanes:
  `layout: { lanes: [Sources, Ingest, Check, Store, Use], flow: forward }`. Each child gets
  the `lane` of its stage. Stores (databases, queues) are a stage of their own, so that a
  reader sees where data rests.
- **Links:** in the direction of the data: `calls` and `flows` into a step, `writes` and
  `publishes` from a step to a store, `flows` from a store to the steps that use it. Give
  every link that happens only in some cases its `when`, and the other cases theirs
  (`risk ≤ 0.8`, `risk > 0.8`): each condition becomes a chip in the map key.
- **`flow: forward`** makes the compiler report a link that goes back or stays in one
  stage. A real loop back (a retry, a correction) is a sign that the stages are wrong, or
  that the process is not a pipeline: then leave `flow` out.
- **Views:** "Overview", and one perspective per case that a reader asks about
  (`when: [risk > 0.8]`). A case that is a whole path through the flow (several links in
  order) is a scenario (recipe 4) rather than a condition. Add a perspective with
  `paths: flow`: it shows the stages as columns of names, and pointing at a name shows
  everything that leads to it and everything it leads to (guide, section 8).
- **Evidence:** the routing code (if/switch on the data), the job or stream definitions,
  the configuration of queues and topics, the tables a step writes to.
- **Mistakes to avoid:** the same condition written in two ways (two chips); conditions on
  every link (only on links that do not always happen); a decision drawn as a node of its
  own when it is a condition on the outgoing links.

```yaml
pplot: 1
title: Order pipeline
perspectives:
  - { id: overview, label: Overview }
  - { id: risky, label: Risky orders, when: [risk > 0.8] }
  - { id: paths, label: Stages as paths, paths: flow }
nodes:
  - id: flow
    kind: area
    layout: { lanes: [Ingest, Check, Store, Use], flow: forward }
    children:
      - { id: api, kind: service, lane: Ingest }
      - { id: checker, kind: service, lane: Check, summary: Scores the risk of an order. }
      - { id: orders, kind: table, lane: Store }
      - { id: review-queue, kind: queue, lane: Store }
      - { id: fulfilment, kind: service, lane: Use }
      - { id: support, kind: service, lane: Use }
links:
  - { from: flow/api, to: flow/checker, kind: calls }
  - { from: flow/checker, to: flow/orders, kind: writes, when: risk ≤ 0.8 }
  - { from: flow/checker, to: flow/review-queue, kind: publishes, when: risk > 0.8 }
  - { from: flow/orders, to: flow/fulfilment, kind: flows }
  - { from: flow/review-queue, to: flow/support, kind: flows }
```

The demo's "Order pipeline" sample is a larger version, with three conditions and their
perspectives.

## 14. A hierarchy as a tree

**Reader's question:** what is above what: which class extends which, who reports to whom,
which question leads to which.

- **Tree of the map:** one container for the hierarchy, with
  `layout: { strategy: tree }`. Its children are the members of the hierarchy; the links
  between them are the branches.
- **Links:** one kind for the branches: `extends`, `implements`, `reports-to`, `leads-to`.
  When the links point from the child to the parent (as `extends` does), add
  `direction: up`, so the parent is still drawn on top. Use `linkKinds` to give the branches
  a quiet look (`extends: { head: open }`).
- **More than one parent:** a node keeps its first parent as its branch; other links to it
  stay ordinary arrows. Write the main parent first.
- **Views:** the outline (`O`) shows the containment; this layout shows the hierarchy of
  the links. A perspective with `only: [extends]` hides every other kind.
- **Evidence:** the `extends` and `implements` clauses, the organisation chart, the
  decision table.
- **Mistakes to avoid:** a tree layout for links that are not a hierarchy (calls, data
  flows: use the default flow); every class of a codebase in one tree (keep 3 to 20 members).

```yaml
pplot: 1
title: Payment methods
linkKinds:
  extends: { head: open }
nodes:
  - id: payments
    kind: module
    layout: { strategy: tree, direction: up }
    children:
      - { id: PaymentMethod, kind: class, summary: Charges and refunds. }
      - { id: Card, kind: class }
      - { id: Wallet, kind: class }
      - { id: BankTransfer, kind: class }
      - { id: CreditCard, kind: class }
      - { id: DebitCard, kind: class }
links:
  - { from: payments/Card, to: payments/PaymentMethod, kind: extends }
  - { from: payments/Wallet, to: payments/PaymentMethod, kind: extends }
  - { from: payments/BankTransfer, to: payments/PaymentMethod, kind: extends }
  - { from: payments/CreditCard, to: payments/Card, kind: extends }
  - { from: payments/DebitCard, to: payments/Card, kind: extends }
```
