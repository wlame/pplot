# Panora: recipes for common diagrams

Each recipe says how to describe one kind of diagram as a Panora map, starting from an
existing codebase. Read [guide.md](guide.md) first: it defines every field used here.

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
- **Mistakes to avoid:** a link from service to service when you know the class and the
  table; a producer linked directly to a consumer; one giant "shared" container.

```yaml
panora: 1
title: Service architecture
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
        children:
          - { id: orders, kind: table }
      - id: broker
        kind: queue
        children:
          - { id: order-created, kind: topic }
links:
  - { from: shop/orders/OrderController, to: shop/orders/OrderRepository, kind: calls }
  - { from: shop/orders/OrderRepository, to: shop/orders-db/orders, kind: writes, protocol: JDBC }
  - { from: shop/orders/OrderController, to: shop/broker/order-created, kind: publishes }
  - { from: shop/broker/order-created, to: shop/billing/ChargeHandler, kind: consumes }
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

```yaml
panora: 1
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
- **Links:** always in the direction the data moves. `reads` goes from the dataset to the
  step that reads it; `writes` goes from the step to the dataset. This differs from recipe
  1, where a reader points at what it reads. In a data-flow map the arrows must form the
  path of the data, so that the layout becomes the flow from the left to the right.
- **Label:** what moves ("orders of the day", "PII removed").
- **Fields:** the columns of each dataset. A step that changes the shape of the data is
  then visible by comparing the two cards.
- **Layout:** put the datasets and steps into lanes, one lane per stage: `Sources`,
  `Processing`, `Outputs`. The reader then sees at once how far along the path a dataset
  is. Without lanes, give the top container `layout: { direction: right }`.
- **Tags:** `pii`, `freshness/hourly`, `owner/…`. One scenario per data product, with its
  steps from the source to the report.
- **Evidence:** job definitions (Airflow, dbt, Spark), SQL `FROM` and `INSERT INTO`,
  connector configuration.

```yaml
panora: 1
title: Data flow of the sales report
nodes:
  - id: pipeline
    kind: area
    layout: { lanes: [Sources, Processing, Outputs] }
    children:
      - id: orders
        kind: table
        lane: Sources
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
  - { from: pipeline/orders, to: pipeline/clean, kind: flows, label: raw orders, tags: [pii] }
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
- **Evidence:** a trace of a real request, an integration test, or reading the handler
  code from the entry point.

```yaml
panora: 1
title: Request sequence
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
  `label` is the column. Columns are fields, not nodes, so a link ends at the table.
- **Tags:** `domain/…`, `pii`, `retention/90d`.
- **Evidence:** migrations, the schema dump, ORM model classes.

```yaml
panora: 1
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
    }
  - { from: shop-db/sales/order_lines, to: shop-db/sales/orders, kind: references, label: order_id }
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
- **Evidence:** Terraform, security groups and firewall rules, Kubernetes services and
  network policies, load-balancer configuration. A connection that no rule allows is not
  a link.

```yaml
panora: 1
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
- **Evidence:** the import statements, read by a parser or the language server.

```yaml
panora: 1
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
