# Lattice

Lattice helps you and your coding agent agree on how a system should work before you implement it. Explore who owns an order, trace what happens after checkout, or check whether two business rules contradict each other.

The model lives in one [Turtle file](examples/online-store-design/.lattice/ontology.ttl) at `.lattice/ontology.ttl`. It links business concepts to bounded contexts, aggregates, commands and events. You inspect the design on a read-only canvas. Your agent can preview and apply changes through the Model Context Protocol (MCP). You review the Git diff and decide what to commit.

[Quickstart](#quickstart) · [Connect an agent](#connect-a-coding-agent) · [Validation](#validate-the-mounted-ontology) · [Your own project](#use-your-own-project) · [Change reference](#model-changes-through-mcp) · [Development](#development)

## Quickstart

Run these commands from the repository root in a POSIX shell with Docker running. One image includes the canvas, MCP server, CLI and Java reasoner. The commands copy the [checkout example](examples/online-store-design/.lattice/ontology.ttl) to a temporary directory so you can experiment without changing the tracked example.

```sh
docker build -f docker/Dockerfile -t lattice:dev .
demo="$(mktemp -d)"
mkdir "$demo/.lattice"
cp examples/online-store-design/.lattice/ontology.ttl "$demo/.lattice/"
docker run --rm -d --name lattice-checkout \
  -p 127.0.0.1:4310:4310 -p 127.0.0.1:4311:4311 \
  -e LATTICE_PROJECT_NAME=online-store-design \
  --mount "type=bind,source=$demo/.lattice,target=/model" lattice:dev
```

Open [the canvas](http://127.0.0.1:4310). Only `$demo/.lattice/` is mounted into the container, at `/model`. The canvas refreshes when the file changes and shows a read error if an edit breaks Turtle syntax.

Keep both ports bound to loopback. The web listener serves the canvas and `GET /api/model` on port `4310`. The MCP listener accepts Streamable HTTP at `/mcp` on port `4311`. Both check Host and Origin. **Any local process with access to MCP can request edits without a credential.**

When you’re done, run `docker stop lattice-checkout`. Docker removes the container. Your copy stays in `$demo` until the temporary directory is cleaned up.

### Trace a scenario

Choose **Trace scenario** and select **Ordering / PlaceOrder** under **Start from**. Select **OrderPlaced** to see two independent reactions to the same event.

```text
PlaceOrder → OrderPlaced
             ├─ Close checkout  → ArchiveCart
             └─ Request payment → InitiatePayment
                                  └─ PaymentReceived
                                     └─ Record payment → MarkOrderPaid → OrderPaid
```

One subscriber archives the cart. The other asks Payments to collect the order total. If the charge succeeds, **PaymentReceived** tells Ordering to mark the order paid. Select a step to inspect its owner, the reason for the reaction and where the flow can go next.

The trace follows the links recorded in the model. **ArchiveCart** has no recorded events and **OrderPaid** has no recorded subscribers. Neither endpoint signals an error. Tracing never runs commands, charges a customer or guarantees delivery order.

### Explore the design example

- **Ordering → Order → OrderLine** shows who owns a line and which rules apply to the order. **Full ontology** keeps the selected type so you can inspect its properties. Use the back arrow to restore the previous selection and zoom, or a breadcrumb to move up.
- **Explore events → OrderPlaced** shows its publisher and subscribers. Expand a command to read its reason or start a trace. Select an aggregate name to open its design.
- Search for **Money** to see the same value object in Cart and Order. **Ebook** has no design assignment and opens in the ontology.

Arrows follow explicit aggregate references. At project level several references between the same contexts collapse into one arrow. A narrow screen shows the same links below each card. Projects without design decisions open on the ontology graph.

## Connect a coding agent

With the quickstart container running, register the dedicated MCP listener in Codex.

```sh
codex mcp add lattice-checkout --url http://127.0.0.1:4311/mcp
```

Start a fresh session and try this prompt.

> Use lattice-checkout to read the model and trace PlaceOrder at that revision. Which subscribers react to OrderPlaced, and how does Ordering learn that payment succeeded? Leave the model unchanged.

| Tool | When to use it |
| --- | --- |
| `read_ontology` | Get the project, revision, model and any completed report for those bytes. |
| `trace_scenario` | Follow the possible commands and events from a starting command. |
| `validate_ontology` | Run a fresh OWLAPI and HermiT check against the saved model. |
| `preview_ontology_change` | Review a proposed diff, validation report and candidate revision without saving. |
| `apply_ontology_change` | Recheck and save a valid change. Pass the reviewed hash as `expectedCandidateRevision`. |

For guided modeling, copy [the discovery skill](skills/lattice-discovery/SKILL.md) to `.agents/skills/lattice-discovery/SKILL.md` in your project and invoke `$lattice-discovery` in a fresh session there. Registering the MCP listener and installing the skill are separate steps. The [standalone demo](#try-a-standalone-project) includes the skill.

### Trace through MCP

Call `trace_scenario` with the full command IRI. To trace the snapshot you just read, include the `revision` from `read_ontology` as `expectedRevision`. A stale revision returns `REVISION_CONFLICT`.

```json
{ "commandIri": "https://example.com/store#PlaceOrder" }
```

The result contains the revision and a flat list of steps in depth-first order. Each step identifies its aggregate by context and root IRI. The starting command has a null `parentIndex`. Other steps point to the zero-based index of their predecessor. Subscriber commands include the reaction that requested them. Sibling order follows IRIs for repeatability.

A branch ends when a command has no recorded events or an event has no subscribers. A step that revisits an ancestor (`cycle`) or joins a previously explored path (`rejoin`) also ends the branch. Its `outcome` identifies the case and `repeatOf` points to the first occurrence.

## Validate the mounted ontology

Lattice checks explicit design links, such as whether a command and the events it emits belong to the same aggregate. OWLAPI checks the OWL 2 DL profile. HermiT checks whether the axioms can hold together and identifies classes that could never have an instance. Free-text rules such as “Each line has a positive quantity” still need implementation and tests.

Compare the canvas model with a CLI read, then run a fresh check inside the quickstart container. The image includes Java 17, OWLAPI 5.1.20 and HermiT 1.4.5.519.

```sh
curl -fsS http://127.0.0.1:4310/api/model
docker exec lattice-checkout lattice read
docker exec lattice-checkout lattice validate
```

To check a specific revision, append `--expected-revision <sha256>`. Lattice hashes the original file bytes, checks that revision, and passes the same snapshot to a fresh Java process. A completed report carries the revision, OWL 2 DL profile status, consistency status, class satisfiability status, and findings. An inconsistent ontology skips the class check. An unsatisfiable named class can occur in an otherwise consistent ontology. The CLI writes completed reports to stdout and exits 0 when all stages pass, or 1 for findings. Input and runner failures produce a JSON error on stderr. Invalid command arguments exit 2.

Validation accepts self-contained Turtle with absolute IRIs or an explicit base. Imports, SWRL rules, and unsupported datatypes are rejected. The input limit is 1 MiB. The server runs one validator at a time, with a 15-second deadline, a 256 MiB JVM heap, and a 256 KiB limit on each output stream. The standalone CLI returns its report to the terminal.

On startup the server restores a matching completed check or validates the saved ontology, even with no browser connected. It polls the mounted file's SHA-256 revision about once a second while idle. Changing the bytes triggers a fresh check, including when an editor replaces the whole file. Edits made during a check are picked up together on the next poll. A successful MCP apply supplies the report for the saved revision, so the server skips a second check. Previews stay private.

The read-only canvas refreshes automatically and shows **Validating…** while it waits for a report matching the displayed revision. Select an impossible type in the inspector to focus its node. A failed check stays visible until a retry or edit. Use `validate_ontology` to retry explicitly. The Docker image includes HermiT. Running the server directly requires the Java runner at the configured image path for validation.

With Bun installed, run the reasoning fixtures against the built image.

```sh
bun tests/infrastructure/hermit/docker-check.ts lattice:dev
```

### Saved calculations

The server saves the last completed validation, findings and bounded inferences as `.lattice/.validation-cache.json`. Keep `.lattice/.validation-cache.json*` out of Git. The cache can contain project facts. It is disposable and stores one revision. The original Turtle remains authoritative. The CLI, previews, rejected changes and failed executions leave the cache alone.

The cache key includes the SHA-256 of the exact Turtle bytes and the version of OWLAPI, HermiT and the Lattice calculation policy. Serialization has stable field order and omits timing and request IDs. A checksum helps detect accidental corruption. Treat the local cache as trusted project data for display only. A missing, damaged or outdated cache triggers a new check. A read-only mount still allows validation in memory. Explicit validation and every apply run HermiT again.

For an impossible named class or an inconsistent ontology, expand **Why this fails** when available. The optional `findings[].axioms` lists one set of jointly conflicting premises. Lattice retests sorted logical axioms with HermiT and keeps a premise only when removing it would resolve the finding. Another independent cause can exist. Explanations use a shared budget of 64 premise tests and 8,192 characters per report, skip anonymous individuals and share the validator deadline. A missing explanation never turns a finding into a pass.

### Inspect inferences

Turn on **Logically derived** above the graph to see HermiT's conclusions as dashed purple links. Hide **Explicitly defined** to isolate the inferred relationships. The inspector lists the conclusions for the model or current selection, including facts about individuals. In the clean store, Ebook is a type of Product via DigitalProduct. Ebook and PhysicalProduct cannot overlap. Hover over the legend or an inspector heading for the underlying OWL term.

The same Java process extracts consequences after checking consistency. The browser switches layers locally. The server keeps the current report in memory and restores matching calculations on restart. The MCP `read_ontology` result includes a `report` when one has completed for that exact revision. `validation: "not-run"` refers to the read operation itself. The canvas receives the report in `latestValidation`. Preview reports belong to the candidate only. No inferred fact is written to Turtle.

Look under `report.inferences` for `subclassEdges`, `equivalentPairs`, `disjointPairs`, `individualTypes` and `objectAssertions`. When present, `sameIndividuals` and `dataAssertions` show additional identities and typed values returned by HermiT. The runner omits explicit facts, built-in classes and impossible classes. A failed profile or consistency check skips extraction. Extraction stops at 512 entries, 128 KiB of entries or 4,096 reasoner queries. When `truncated` is true the result is partial. The existing process timeout and output limit still apply.

## Use your own project

Build `lattice:dev` as shown in the [quickstart](#quickstart). Stop the quickstart container to reuse ports `4310` and `4311`, or choose a separate pair of host ports for each project.

1. Copy [docker/compose.yaml](docker/compose.yaml) to your project root as `compose.yaml`. The Compose file uses the locally built image.
2. Place your model at `.lattice/ontology.ttl`. An empty file works for a new model. Add `.lattice/.validation-cache.json*` to `.gitignore` and track the Turtle file in Git.
3. Run `LATTICE_PROJECT_NAME=my-project docker compose up -d` from that root. For custom ports, set `LATTICE_HOST_PORT` and `LATTICE_MCP_HOST_PORT` in the same shell command or in the project's `.env`.
4. [Connect your agent](#connect-a-coding-agent) using a distinct server name and the project's MCP port. Check the project name returned by `read_ontology` before editing. Review changes with `git diff -- .lattice/ontology.ttl`.

Use `docker compose down` to stop the project. The file stays on the host.

### Run the online store in Docker

For just the four product classes, the developer Compose file mounts [the small store](examples/online-store/.lattice/ontology.ttl) directly from this checkout. **MCP edits here change the tracked example.** This model opens on the ontology graph and has no commands to trace. Run from the repository root with the default ports free.

```sh
docker compose -f docker/compose.dev.yaml up --build -d
docker compose -f docker/compose.dev.yaml exec -T lattice lattice read
docker compose -f docker/compose.dev.yaml exec -T lattice lattice validate
```

Open [the canvas](http://127.0.0.1:4310) to inspect the results. Stop this instance with `docker compose -f docker/compose.dev.yaml down`.

### Try a standalone project

With `lattice:dev`, Bun and Git available, create a disposable Git repository. The script copies the current [small store](examples/online-store/.lattice/ontology.ttl), Compose file and discovery skill, then creates a baseline commit in the new repo. Local edits to the example are included. The script refuses to overwrite an existing directory.

```sh
bun run demo
cd .dev/online-store
LATTICE_HOST_PORT=4320 LATTICE_MCP_HOST_PORT=4321 docker compose up -d
codex mcp add lattice-demo --url http://127.0.0.1:4321/mcp
```

Open [the disposable store](http://127.0.0.1:4320) and start Codex in its directory. Ask the agent to use `lattice-demo` to check whether the store can have an Ebook. If the example declares Ebook under both disjoint categories, the canvas flags the impossible class. For a passing exercise, start with the [clean seed](tests/fixtures/online-store.ttl) in the disposable project.

Ask the agent to add Audiobook under DigitalProduct because the store now sells downloadable audiobooks. Inspect the new class on the canvas and run `git diff -- .lattice/ontology.ttl` on the host. Stop the demo with `docker compose down` from its directory.

## Model changes through MCP

The same `change` object works with `preview_ontology_change` and `apply_ontology_change`. Use absolute IRIs and supply a business reason for each change.

Jump to [example facts](#test-a-scenario-without-saving), [object properties](#object-properties), [data properties](#data-properties), [restrictions](#cardinality-and-logical-restrictions), [aggregate ownership](#contexts-and-aggregate-ownership), [RDF migration](#native-rdf-and-migration) or [commands and events](#commands-domain-events-and-subscriptions).

| Change kind | Fields | Effect |
|---|---|---|
| `addClass` | `iri` | Declare a new named class without a parent. |
| `addSubclass` | `iri`, `parentIri` | Declare a new child under an existing parent. |
| `addSubclassOf` | `iri`, `parentIri` | Link an existing child to an existing parent. |
| `removeSubclassOf` | `iri`, `parentIri` | Remove the asserted child-to-parent link. |
| `addDisjointWith` | `iri`, `otherIri` | Declare two existing classes disjoint. |
| `removeDisjointWith` | `iri`, `otherIri` | Remove the explicit declaration in either or both directions. |
| `defineObjectProperty` | `iri`, `domainIri`, `rangeIri` | Declare a named property with an existing class at each end. |
| `defineDataProperty` | `iri`, `domainIri`, `datatypeIri` | Declare a typed attribute on an existing class. |
| `addRestriction` | `iri`, `propertyIri`, `restriction`, optional `equivalent` | Constrain a class or define it by a property restriction. |
| `addInverseOf` | `iri`, `inverseIri` | Link two declared object properties in opposite directions. |
| `defineClassExpression` | `iri`, `operator`, `memberIris` | Define a class as a union or intersection of named classes. |
| `addIndividual` | `iri`, optional `classIri` | Declare a named individual, optionally with its first type. |
| `addType` | `iri`, `classIri` | Assert another class membership. |
| `addObjectAssertion` | `iri`, `propertyIri`, `objectIri` | Relate two individuals. Set `negative: true` to explicitly deny the link. |
| `addDataAssertion` | `iri`, `propertyIri`, `value`, `datatypeIri` | Assert a typed value using its lexical string and full XSD IRI. Set `negative: true` to deny that value. |
| `addSameAs`, `addDifferentFrom` | `iri`, `otherIri` | Assert identity or distinctness. Different names alone allow identity. |
| `addEquivalentClass`, `removeEquivalentClass` | `iri`, `otherIri` | Add or remove explicit equivalence of two named classes. |
| `addClassExpression` | `iri`, `expression`, optional `equivalent` | Add a nested condition or a complete definition. |
| `addPropertyCharacteristic` | `iri`, `characteristic` | Constrain a property. |
| `addPropertyRelation` | `iri`, `otherIri`, `relation` | Link properties of the same kind. |
| `addPropertyChain` | `iri`, `propertyIris` | Assert that following the ordered object properties implies the target property. |
| `addKey` | `iri`, `propertyIris` | Identify named instances of a class by shared values for each key property. |
| `removeRule`, `removeFact` | `rule` or `fact` from the read projection | Remove an asserted rule or fact. |
| `renameEntity` | `iri`, `newIri` | Change the identifier of a class, property or individual and its RDF references. |
| `removeEntity` | `iri` | Remove an unused declaration and its domain, range and supported decision annotations. |
| `batch` | `changes` | Preview or apply 1–32 ordered changes together. |
| `defineContext`, `updateContext` | `name`, `purpose` | Record or revise a responsibility, even before assigning any types. |
| `defineAggregate` | `rootIri`, `context`, `name`, `invariants`, optional `members` and `references` | Set a boundary around an existing class. |
| `updateAggregate` | Same fields, all three lists required | Replace the definition identified by context and root IRI. |
| `migrateDesign` | No additional fields | Convert remaining legacy context and aggregate annotations to native RDF. |
| `defineDomainEvent`, `updateDomainEvent` | `iri`, `name`, `context`, `rootIri` | Record a business fact and its publishing aggregate. |
| `defineCommand`, `updateCommand` | `iri`, `name`, `context`, `rootIri`, `emits` | Identify the handling aggregate and possible event IRIs. Use an empty list if none are known. |
| `defineReaction`, `updateReaction` | `iri`, `name`, `eventIri`, `commandIri` | Listen for an event and request a command. The handler identifies the subscriber. |
| `removeBehavior` | `iri` | Remove an unreferenced command, event or reaction. |

For a new project, start with an empty `.lattice/ontology.ttl` file. Use `addClass` for Product, DigitalProduct, PhysicalProduct and Ebook. Use `addSubclassOf` to place both categories under Product and Ebook under DigitalProduct. Finally, use `addDisjointWith` for the two categories. A missing file still returns `MODEL_MISSING`.

1. Call `read_ontology` with `{}` and check the returned project and revision. Call `validate_ontology` with `expectedRevision` to check that exact snapshot.
2. Call `preview_ontology_change` with the saved revision, a business reason and one change. For example, if the store has mistakenly classified Ebook under both disjoint categories, preview this repair.

```json
{
  "expectedRevision": "<current SHA-256>",
  "reason": "Ebooks are downloads. The store ships no physical copy.",
  "change": {
    "kind": "removeSubclassOf",
    "iri": "https://example.com/store#Ebook",
    "parentIri": "https://example.com/store#PhysicalProduct"
  }
}
```

3. Review `diff.added`, `diff.removed`, the reason and the validation `report`. The preview identifies the saved `baseRevision` and the proposed `candidateRevision`. A completed check with findings returns `canApply: false`. Preview leaves the file and canvas unchanged.
4. After approval, call `apply_ontology_change` with the same request plus `expectedCandidateRevision` set to the preview's `candidateRevision`. Apply rebuilds and checks the candidate. A different candidate returns `PREVIEW_MISMATCH`. A changed source returns `REVISION_CONFLICT`. Reread and preview again in either case. Existing callers can omit the candidate hash, which skips the comparison to a reviewed preview.
5. Reread the saved revision. The canvas refreshes automatically. For the Ebook repair, the child's class details show the removal reason.

To add a new subclass, preview and apply a request like this one.

```json
{
  "expectedRevision": "<current SHA-256>",
  "reason": "The store sells downloadable audiobooks.",
  "change": {
    "kind": "addSubclass",
    "iri": "https://example.com/store#Audiobook",
    "parentIri": "https://example.com/store#DigitalProduct"
  }
}
```

With `negative: true`, object and data facts use standard `owl:NegativePropertyAssertion`. Under OWL's open-world semantics, an absent fact is unknown. An explicit denial conflicts with an asserted or entailed positive fact.

### Test a scenario without saving

Use a preview to test a hypothetical fact against the OWL rules. For example, could one book be both an Ebook and a PhysicalProduct? On the [clean store fixture](tests/fixtures/online-store.ttl), send the following to `preview_ontology_change` using the revision from `read_ontology`.

```json
{
  "expectedRevision": "<current SHA-256>",
  "reason": "Check whether the same ebook can also be a physical product.",
  "change": {
    "kind": "batch",
    "changes": [
      { "kind": "addIndividual", "iri": "https://example.com/store#book42", "classIri": "https://example.com/store#Ebook" },
      { "kind": "addType", "iri": "https://example.com/store#book42", "classIri": "https://example.com/store#PhysicalProduct" }
    ]
  }
}
```

This returns `canApply: false` with an inconsistency. Stop after preview for hypothetical examples. To explore a passing scenario, omit the second step and inspect the inferred types DigitalProduct and Product. After a save, select an item under **Examples** to see its explicitly defined facts and enable **Logically derived** for the conclusions. The read projection exposes `individuals` and `facts` separately from the report.

Each step sees previous steps. The batch shares one reason, one final HermiT check and one conditional save. Nested batches are rejected. The diff lists the additions, removals and any `renamed` mappings across the ordered steps. To replace a rule, remove the exact projected rule and add its replacement in the same batch. A failed step, revision mismatch or rejected final candidate leaves the saved ontology untouched.

Removals work on explicit statements, including supported inline expressions and lists. Unsafe source edits such as a shared blank node fail with `UNSUPPORTED_EDIT`. Remove references before deleting an entity. Renames update structured rule references and preserve comments and free text. Lattice records fact and lifecycle decisions as JSON literals on the declared OWL annotation property `urn:lattice:editReason`. Earlier decisions may retain old values after removal. Use synthetic records for examples.

### Object properties

Once Customer and Order exist, preview the relationship a customer uses to place an order. Use a fresh absolute property IRI. Several properties can share endpoints, and both endpoints can be the same class.

```json
{
  "expectedRevision": "<current SHA-256>",
  "reason": "A customer places an order at checkout.",
  "change": {
    "kind": "defineObjectProperty",
    "iri": "https://example.com/store#places",
    "domainIri": "https://example.com/store#Customer",
    "rangeIri": "https://example.com/store#Order"
  }
}
```

The change adds an `owl:ObjectProperty`, its `rdfs:domain` and `rdfs:range`, and the reason as a `urn:lattice:propertyReason` annotation. Given `:alice :places :order1`, HermiT can infer that Alice is a Customer and order1 is an Order. A conflicting disjoint type can make the ontology inconsistent. The declaration alone allows a customer with zero orders.

The read projection exposes `objectProperties` and `propertyDecisions` when present. Select a blue arrow or its label to inspect the property IRI, reason, domain and range. The arrow shows the declared domain and range. It makes no claim that any individual orders exist. The type inspector lists incoming and outgoing relationships.

The canvas supports explicitly declared object properties with one named domain and one named range. External definitions with missing, multiple or anonymous endpoints stay in Turtle and produce coverage warnings. Multiple domains or ranges have intersection semantics, so drawing independent arrows for them could be misleading.

### Data properties

Use `defineDataProperty` with a fresh property IRI, an existing class IRI and a full datatype IRI. For example, preview this request after reading the current revision.

```json
{
  "expectedRevision": "<current SHA-256>",
  "reason": "The catalog lists the selling price of each product.",
  "change": {
    "kind": "defineDataProperty",
    "iri": "https://example.com/store#price",
    "domainIri": "https://example.com/store#Product",
    "datatypeIri": "http://www.w3.org/2001/XMLSchema#decimal"
  }
}
```

The supported XML Schema datatypes are `string`, `integer`, `decimal`, `boolean` and `dateTime`. Each uses the namespace `http://www.w3.org/2001/XMLSchema#`. Apply writes an `owl:DatatypeProperty` declaration, `rdfs:domain`, `rdfs:range` and a `urn:lattice:propertyReason` annotation to the same Turtle file.

The read projection lists these declarations in `dataProperties` and their reasons in `propertyDecisions`. Type cards show up to five directly declared attributes. Select a row to inspect its full IRI, datatype, reason and domain. The type inspector lists every attribute. Unsupported datatypes and ambiguous definitions produce coverage warnings and remain in the file.

With that declaration, a price of `19.99` is compatible with the decimal range. Asserting `:book42 :price "expensive" .` makes the ontology inconsistent. The declaration alone allows a product without a recorded price and places no limit on how many prices a product can have.

### Cardinality and logical restrictions

Create the classes and properties first. Use the same revision, preview, reason and apply workflow. For example, once Order, OrderLine and the object property contains exist, preview the following.

```json
{
  "expectedRevision": "<current SHA-256>",
  "reason": "An order includes at least one line.",
  "change": {
    "kind": "addRestriction",
    "iri": "https://example.com/store#Order",
    "propertyIri": "https://example.com/store#contains",
    "restriction": { "kind": "min", "count": 1 }
  }
}
```

| Restriction kind | Fields | Meaning |
|---|---|---|
| `min`, `max`, `exact` | `count` from 0 to 2,147,483,647, optional `targetIri` | Count distinct values. A target limits the count to values of the specified type. |
| `someValuesFrom` | `targetIri` | At least one value belongs to this type. |
| `allValuesFrom` | `targetIri` | Any values that exist must belong to this type. Zero values are allowed. |
| `hasValue` | `value` | A specific value must occur. Other values may also occur. |

For an object property, use an existing class as the target and an individual such as `{"kind":"iri","value":"https://example.com/store#alice"}` for a fixed value. For a data property, use a supported XSD datatype as the target and a typed value such as `{"kind":"literal","value":"0.00","datatypeIri":"http://www.w3.org/2001/XMLSchema#decimal"}`.

By default a restriction is necessary for membership in the class. Setting `equivalent: true` on the change also makes it sufficient. For example, define FreeProduct by a price of zero to infer membership from the price. OWL allows unknown values. A missing line in a record alone cannot contradict a minimum of one. A maximum of zero on the same property makes Order impossible, so Lattice blocks that change.

Use `defineClassExpression` with `operator` set to `intersectionOf` or `unionOf` and 2–128 distinct existing class IRIs in `memberIris`. For example, FreeEbook can be defined as the intersection of FreeProduct and Ebook. A union permits overlap unless other axioms prohibit it.

### Inverse properties

Declare both object properties first. If Customer places Order and Order placedBy Customer, use the following change.

```json
{
  "kind": "addInverseOf",
  "iri": "https://example.com/store#places",
  "inverseIri": "https://example.com/store#placedBy"
}
```

Given `:alice :places :order1 .`, HermiT can now infer `:order1 :placedBy :alice .` Select the reverse relationship in the relationship inspector to navigate to the other property.

These changes append standard OWL axioms and a `urn:lattice:ruleDecision` annotation preserving the reason. Reads expose `projection.rules` and `projection.ruleDecisions`. Unrecognized structures remain in the file with coverage warnings.

### Nested expressions and property rules

For example, define a Buyer as a Customer who places some Order. Declare the classes and property first. Use this `change` in a preview.

```json
{
  "kind": "addClassExpression",
  "iri": "https://example.com/store#Buyer",
  "equivalent": true,
  "expression": {
    "kind": "intersectionOf",
    "members": [
      { "kind": "class", "iri": "https://example.com/store#Customer" },
      {
        "kind": "restriction",
        "propertyIri": "https://example.com/store#places",
        "restriction": { "kind": "someValuesFrom", "targetIri": "https://example.com/store#Order" }
      }
    ]
  }
}
```

Combine `intersectionOf` and `unionOf` with `members`, `complementOf` with an `operand`, and `oneOf` with `individualIris`. Expressions allow 8 levels and 128 nodes. Use `addRestriction` for a standalone restriction. Its `hasSelf` form requires an object property that links the individual to itself.

Object properties accept `FunctionalProperty`, `InverseFunctionalProperty`, `TransitiveProperty`, `SymmetricProperty`, `AsymmetricProperty`, `ReflexiveProperty` and `IrreflexiveProperty`. Data properties accept `FunctionalProperty`. For relations use `subPropertyOf`, `equivalentProperty` or `propertyDisjointWith`. Property chains require at least two object property IRIs. Keys allow object and data properties. A key can imply identity between named individuals. It does not require an explicit value on every record.

The typed editor covers the operations listed here. OWLAPI checks the OWL 2 DL profile of the complete candidate, including restrictions on combining cardinality with transitive properties.

### Contexts and aggregate ownership

Start with what the team knows. A context can begin with just a name and a purpose. This example uses the classes in the original online store. Pass this `change` to preview with a fresh revision and reason.

```json
{
  "kind": "batch",
  "changes": [
    { "kind": "defineContext", "name": "Catalog", "purpose": "Describe products for sale." },
    {
      "kind": "defineAggregate", "context": "Catalog", "name": "Product",
      "rootIri": "https://example.com/store#Product",
      "invariants": []
    }
  ]
}
```

Each aggregate has a unique name and root within its context. Lattice checks these rules when reading a file and before reasoning about an edit.

- Each member has an existing class `iri` and a `role` of `entity` or `valueObject`. Within a context, a root or entity has one owner. A value object can occur in multiple aggregates. A class may have another role in another context.
- References identify a different aggregate by `targetContext` and `targetRootIri`. Define targets first in a batch. File order is irrelevant when reading. An OWL subclass or property never grants ownership.
- Use `invariants: []` until rules are known. Recorded rules guide implementation. HermiT checks OWL axioms and cannot verify free-text rules or ownership.
- Use `updateContext` to change the purpose. For `updateAggregate`, send all of `members`, `references` and `invariants`. An empty list clears that part. Review the diff and pass the preview's candidate revision when applying.

### Native RDF and migration

The project keeps one `ontology.ttl` with a self-contained vocabulary under the reserved `urn:lattice:` prefix. Contexts, aggregates, commands, events and reactions are named OWL individuals. Object properties connect them. Annotations hold names, explanations, free-text rules and links to business class IRIs. For example, an aggregate uses `lattice:root :Order` to identify the class its root represents. The canvas keeps the design vocabulary out of the business type and example lists.

Older projects with JSON context and aggregate annotations remain readable. Reading never migrates a file. To migrate the entire design, preview `{"kind":"migrateDesign"}` with a fresh revision and reason, inspect the diff and apply with `expectedCandidateRevision`. An ordinary design edit converts the records it changes and any legacy dependencies it needs. Original reasons survive migration. Legacy context names without a purpose can receive one later with `defineContext`. Unrelated ontology annotations, including class decisions and the edit log, retain their existing format.

### Commands, domain events and subscriptions

The read projection includes `commands`, `events` and `reactions` when present. A command requests work. An event describes something that happened. A reaction links one event to one command. For example, preview this batch against a fresh copy of the design store to model an alternative outcome.

```json
{
  "kind": "batch",
  "changes": [
    {
      "kind": "defineDomainEvent",
      "iri": "https://example.com/store#PaymentDeclined",
      "name": "PaymentDeclined",
      "context": "Payments",
      "rootIri": "https://example.com/store#Payment"
    },
    {
      "kind": "updateCommand",
      "iri": "https://example.com/store#InitiatePayment",
      "name": "InitiatePayment",
      "context": "Payments",
      "rootIri": "https://example.com/store#Payment",
      "emits": ["https://example.com/store#PaymentReceived", "https://example.com/store#PaymentDeclined"]
    },
    {
      "kind": "defineCommand",
      "iri": "https://example.com/store#RequestNewPaymentMethod",
      "name": "RequestNewPaymentMethod",
      "context": "Ordering",
      "rootIri": "https://example.com/store#Order",
      "emits": []
    },
    {
      "kind": "defineReaction",
      "iri": "https://example.com/store#RecoverCheckout",
      "name": "Recover checkout",
      "eventIri": "https://example.com/store#PaymentDeclined",
      "commandIri": "https://example.com/store#RequestNewPaymentMethod"
    }
  ]
}
```

Use fresh project IRIs for definitions. Names are unique per kind within each context. Define events before commands and reactions last in an ordered batch. Updates replace all fields at the same IRI. Remove reactions and detach emitted events before deleting their targets. A reaction can cross contexts. Each event and command pair has at most one reaction.

Lattice checks explicit references and verifies that a command only emits events owned by its handling aggregate. OWLAPI checks the complete file's OWL 2 DL profile. HermiT checks consistency and class satisfiability, including disjoint design roles and the domains and ranges of the links. For example, a reaction that triggers an event instead of a command contradicts the vocabulary. OWL alone permits unknown links. These checks do not execute commands, simulate timing or promise successful delivery. Use **Explore events** to inspect one event at a time or [trace a scenario](#trace-a-scenario) to follow all the branches.

### Editing existing class relationships

Adding a subclass or disjointness link between existing classes requires distinct endpoints and rejects duplicate assertions. Disjointness is symmetric. Both directions count as one pair, and a removal preview lists each asserted direction it will remove. The `urn:lattice:relationshipDecision` annotation records the reason for `addSubclassOf`, `addDisjointWith` and `removeDisjointWith` in `relationshipDecisions`. Use `subclassEdges` and `disjointPairs` for the current relationships.

`removeSubclassOf` removes all occurrences of one exact, asserted, named edge. It handles standalone triples and comma or semicolon lists, preserves comments and unrelated statements, and reparses the result to check that only the requested assertion disappeared. An absent or inferred edge returns `SUBCLASS_NOT_ASSERTED`. An unsafe edit, including one that would drop a class from the projection, returns `UNSUPPORTED_EDIT`. Other paths may still imply the same relationship. The declared annotation `urn:lattice:removedSubclassOf` records the former parent IRI and reason on the child. These appear in `subclassRemovals` separately from current relationships.

The validator receives the exact candidate before saving. Any profile failure, inconsistency, impossible class or runner failure blocks the change. A rejected candidate’s findings go to the caller. The canvas only shows reports for saved revisions. A successful write replaces the file and returns its new revision. Lattice leaves the Git diff for review.

Writers claim `.lattice/.ontology.ttl.lock/`, recheck the current hash and atomically rename a temporary sibling over `ontology.ttl`. A stale revision requires a fresh read. External editors can still race the final rename. If a crash leaves a lock, stop all Lattice writers for that project, verify the current file, remove the empty lock directory with `rmdir .lattice/.ontology.ttl.lock`, and reread before retrying. The container user needs write permission on the mounted directory and file.

## Development

Use Bun 1.4.4 and Node.js 24 or newer. From this directory run

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run build
LATTICE_MODEL_DIR=examples/online-store/.lattice bun run serve
```

## Read a project

Run the local CLI from this checkout. Supply either the project root (which contains `.lattice/`) or the model directory (which contains `ontology.ttl`).

```sh
bun run --silent lattice read --project-root examples/online-store
```

```sh
LATTICE_MODEL_DIR=examples/online-store/.lattice bun run --silent lattice read
```

The CLI runs once and exits. Success writes a JSON view to stdout. Failures write a JSON error to stderr and exit with status 1 for a failed read or 2 for invalid arguments. A model must use absolute IRIs or declare a base for its relative IRIs.

## Source layout

| Location | Responsibility |
| --- | --- |
| `src/apps/cli/main.ts` | Select the project and invoke the typed read or validation use case. |
| `src/apps/local/` | Select one project, create its adapters and start both Hono listeners in one Bun process. |
| `src/apps/api/` | Serve the read-only web assets, model and revision-matched validation report. |
| `src/apps/mcp/` | Expose read, trace, validate, preview and apply as MCP tools on a dedicated listener. |
| `src/apps/web/` | Private Bun workspace for the canvas, including React dependencies, shadcn components and Vite configuration. The root `bun run build:web` delegates to this workspace and writes `dist/web/`. |
| `docker/` | Build and run the local image. The developer Compose file extends the standalone runtime definition. |
| `src/application/` | Read, trace, validate, preview and apply use cases, outbound ports, revision checks and shared RDF mapping. |
| `src/domain/` | Class and property identity, asserted relationships, aggregate boundaries, command and event ownership, and scenario tracing. |
| `src/infrastructure/filesystem/` | Read exact bytes, hash before decoding UTF-8, and save under a revision lock. |
| `src/infrastructure/hermit/` | Bounded Java subprocess adapter. The flat `runner/` directory holds its Maven manifest and Java entry point. |
| `src/infrastructure/turtle/` | Parse Turtle and serialize new assertions through N3. |

The [clean store fixture](tests/fixtures/online-store.ttl) declares four classes. Ebook is a direct subclass of DigitalProduct. DigitalProduct and PhysicalProduct are direct subclasses of Product and form one explicit disjoint pair.

A successful read must report the revision, the asserted projection, any coverage warnings, and `validation: "not-run"`. It must leave the project directory byte-for-byte intact. Missing input and malformed Turtle have distinct error codes.

## Use case inputs and errors

Each Lattice-owned operation with inputs takes one typed object with readonly fields. A read invocation receives its query and dependencies at construction. Project selection happens at startup, so the [read contract](src/application/use-cases/read-ontology/contract.ts) accepts a strict empty-object query.

```ts
const result = await new ReadOntology({
  query: {},
  dependencies: { repository, parser },
}).execute();
```

The [UseCase base class](src/application/execution/use-case.ts) validates the input before calling the operation's handler. A schema mismatch returns a failed `Result` with code `INVALID_USE_CASE_INPUT`. Expected repository and syntax failures also travel in `Result.error`. Each [LatticeError](src/domain/errors.ts) serializes to a stable code and public message. An unexpected exception rejects the read with `READ_ONTOLOGY_FAILED` and retains its cause for diagnostics.

The [read operation](src/application/use-cases/read-ontology/read-ontology.ts) takes a repository and Turtle parser through [application-owned ports](src/application/ports/). The [shared projection](src/application/ontology/load-projection.ts) includes classes, relationships, properties, rules, individuals, asserted facts and any design decisions. Coverage warnings identify omitted predicates and unsupported property definitions. The read itself reports `validation: "not-run"`. The [validation operation](src/application/use-cases/validate-ontology/validate-ontology.ts) returns a separate report for an exact snapshot.

The [trace use case](src/application/use-cases/trace-scenario/trace-scenario.ts) loads the same projection, checks the optional revision and calls the [domain traversal](src/domain/design/trace-scenario.ts). The canvas calls that same function on its displayed projection. Both paths use the recorded links without calling HermiT or saving a scenario.
