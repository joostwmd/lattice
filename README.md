# Lattice

Lattice lets a developer and a coding agent explore and change a project’s Turtle ontology. One Docker image runs the read-only canvas, a separate local MCP listener, and OWLAPI with HermiT. The CLI can also read and validate the same file.

## Run the online store in Docker

From this checkout, run

```sh
docker compose -f docker/compose.dev.yaml up --build -d
```

Open [the canvas](http://127.0.0.1:4310). Compose builds `lattice:dev` and mounts only `examples/online-store/.lattice/` at `/model` with write access for MCP changes. The host owns `ontology.ttl` and Git. The next read sees the file directly, including edits made by replacing it on save. The canvas refreshes automatically and shows a read error if an edit breaks Turtle syntax.

Read the same revision through the CLI or the browser's JSON endpoint.

```sh
docker compose -f docker/compose.dev.yaml run --rm --no-deps lattice read
curl -sS http://127.0.0.1:4310/api/model
```

Compose publishes two loopback ports. Port `4310` serves the canvas and `GET /api/model`. Port `4311` serves Streamable HTTP at `POST /mcp`. Both check Host and Origin. Any local process that can reach MCP can read, validate and request edits without a credential. Keep the ports bound to loopback. For additional instances, give each project its own `LATTICE_HOST_PORT` and `LATTICE_MCP_HOST_PORT`.

Stop the checkout’s instance with `docker compose -f docker/compose.dev.yaml down`. The model stays on the host.

### Explore the design example

The [design store](examples/online-store-design/.lattice/ontology.ttl) includes three bounded contexts, four aggregates and a checkout scenario. To try it on a disposable copy, run from the repository root.

```sh
docker build -f docker/Dockerfile -t lattice:design .
demo="$(mktemp -d)"
cp -R examples/online-store-design/.lattice "$demo/"
docker run --rm --name lattice-design -p 127.0.0.1:14310:4310 -p 127.0.0.1:14311:4311 \
  -e LATTICE_PROJECT_NAME=online-store-design \
  --mount "type=bind,source=$demo/.lattice,target=/model" lattice:design
```

Open [the design canvas](http://127.0.0.1:14310). Select **Ordering → Order → OrderLine** to see who owns the line, which rules apply to the order and which ontology properties describe the line. **Full ontology** keeps the selected type. Use the back arrow to restore the previous selection and zoom, or a breadcrumb to move up. Searching for **Money** shows both uses of the same value object. **Ebook** has no design assignment and opens in the ontology.

Arrows follow explicit aggregate references. At project level several references between the same contexts collapse into one arrow. A narrow screen shows the same links below each card. Projects without design decisions open on the ontology graph.

Select **Explore events → OrderPlaced**. The Order aggregate handles **PlaceOrder**. Two subscribers react independently. Payments starts collection and the Cart aggregate archives the cart. Follow **PaymentReceived → OrderPaid** to see how Ordering learns about successful payment. Select an aggregate name to return to its design. Expand a command to see its reason.

### Trace a scenario

Choose **Trace scenario**, then select **Ordering / PlaceOrder** under **Start from**. You can also expand a command in the event view and trace from there. Select **OrderPlaced** to see the two branches. **ArchiveCart** ends with no recorded events. **InitiatePayment** can lead through **PaymentReceived** and **MarkOrderPaid** to **OrderPaid**. The step inspector links to the owning aggregate, the previous step and possible next steps.

Agents can call the read-only `trace_scenario` MCP tool with the following input. To pin the trace to the model you just read, also pass its SHA-256 `expectedRevision`.

```json
{ "commandIri": "https://example.com/store#PlaceOrder" }
```

The result includes the revision and a flat list of steps in depth-first order. Each step identifies its aggregate by context and root IRI. The starting command has a null `parentIndex`. Other steps point to the zero-based index of their predecessor. Subscriber commands include the reaction that requested them. Sibling order follows IRIs for repeatability and carries no timing guarantee.

The trace stops a branch at a command with no recorded events, an event with no subscribers, a cycle back to an ancestor or a previously explored continuation. The latter two include the first step's index in `repeatOf` and differ by `outcome` (`cycle` or `rejoin`). Tracing follows explicit links on the displayed revision. It never runs commands, writes a scenario or asks HermiT to infer execution paths.

### Validate the mounted ontology

Run a check inside the running instance. The image includes Java 17, OWLAPI 5.1.20, and HermiT 1.4.5.519.

```sh
docker compose -f docker/compose.dev.yaml exec -T lattice lattice validate
```

To check a specific revision, append `--expected-revision <sha256>`. Lattice hashes the original file bytes, checks that revision, and passes the same snapshot to a fresh Java process. A completed report carries the revision, OWL 2 DL profile status, consistency status, class satisfiability status, and findings. An inconsistent ontology skips the class check. An unsatisfiable named class can occur in an otherwise consistent ontology. The CLI writes completed reports to stdout and exits 0 when all stages pass, or 1 for findings. Input and runner failures produce a JSON error on stderr. Invalid command arguments exit 2.

Validation accepts self-contained Turtle with absolute IRIs or an explicit base. Imports, SWRL rules, and unsupported datatypes are rejected. The input limit is 1 MiB. The server runs one validator at a time, with a 15-second deadline, a 256 MiB JVM heap, and a 256 KiB limit on each output stream. The standalone CLI returns its report to the terminal.

On startup the server restores a matching completed check or validates the saved ontology, even with no browser connected. It polls the mounted file's SHA-256 revision about once a second while idle. Changing the bytes triggers a fresh check, including when an editor replaces the whole file. Edits made during a check are picked up together on the next poll. A successful MCP apply supplies the report for the saved revision, so the server skips a second check. Previews stay private.

The read-only canvas refreshes automatically and shows **Validating…** while it waits for a report matching the displayed revision. Select an impossible type in the inspector to focus its node. A failed check stays visible until a retry or edit. Use `validate_ontology` to retry explicitly. The Docker image includes HermiT. Running the server directly requires the Java runner at the configured image path for validation.

To run the reasoning fixtures against the built image:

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

### Connect a coding agent

For Codex, point the project’s MCP entry at the dedicated listener. Replace any previous entry that pointed at port 4310 or used a bearer token. Use distinct names and ports for simultaneous projects.

```sh
codex mcp add lattice-online-store --url http://127.0.0.1:4311/mcp
```

For an existing project, copy [the discovery skill](skills/lattice-discovery/SKILL.md) to `.agents/skills/lattice-discovery/SKILL.md` in the project root. Start a fresh session there and invoke `$lattice-discovery`. The demo includes the skill automatically. Connecting the MCP endpoint and loading the skill are separate steps.

### Try a standalone project

After building the image, create a disposable Git repository. The command copies the current store example, Compose file and skill into a new directory and creates a baseline commit there. If you have been experimenting with the example, those edits also appear in the copy.

```sh
bun run demo
cd .dev/online-store
LATTICE_HOST_PORT=4320 LATTICE_MCP_HOST_PORT=4321 docker compose up -d
codex mcp add lattice-demo --url http://127.0.0.1:4321/mcp
```

Open [the disposable store](http://127.0.0.1:4320) and start Codex in its directory. Ask the agent to use `lattice-demo` to check whether the store can have an Ebook. If the example declares Ebook under both disjoint categories, the canvas flags the impossible class. For a passing exercise, start with the [clean seed](tests/fixtures/online-store.ttl) in the disposable project.

Ask the agent to add Audiobook under DigitalProduct because the store now sells downloadable audiobooks. Inspect the new class on the canvas and run `git diff -- .lattice/ontology.ttl` on the host. To use another project, copy [docker/compose.yaml](docker/compose.yaml) next to its `.lattice/` directory, set `LATTICE_PROJECT_NAME`, and run `docker compose up -d` there.

### Model changes through MCP

The same `change` object works with `preview_ontology_change` and `apply_ontology_change`. Use absolute IRIs and supply a business reason for each change.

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

On the clean store fixture, send the following to `preview_ontology_change` using the revision from `read_ontology`.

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

Lattice checks explicit references and verifies that a command only emits events owned by its handling aggregate. OWLAPI checks the complete file's OWL 2 DL profile. HermiT checks consistency and class satisfiability, including disjoint design roles and the domains and ranges of the links. For example, a reaction that triggers an event instead of a command contradicts the vocabulary. OWL alone permits unknown links. These checks do not execute commands, simulate timing or promise successful delivery. The canvas follows one event at a time, including when reactions form cycles.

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
| `src/application/` | Read, validate, preview and apply use cases, outbound ports, revision checks and shared RDF mapping. |
| `src/domain/` | Class and property identity, asserted relationships, aggregate boundaries and invariants. |
| `src/infrastructure/filesystem/` | Read exact bytes, hash before decoding UTF-8, and save under a revision lock. |
| `src/infrastructure/hermit/` | Bounded Java subprocess adapter. The flat `runner/` directory holds its Maven manifest and Java entry point. |
| `src/infrastructure/turtle/` | Parse Turtle and serialize new assertions through N3. |

The [store fixture](examples/online-store/.lattice/ontology.ttl) declares four classes. Ebook is a direct subclass of DigitalProduct. DigitalProduct and PhysicalProduct are direct subclasses of Product and form one explicit disjoint pair.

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

The [read operation](src/application/use-cases/read-ontology/read-ontology.ts) takes a repository and Turtle parser through [application-owned ports](src/application/ports/). Its mapper includes named classes, explicit subclass and disjointness relationships, object and data properties with one named domain and a supported range, supported rules, individuals and asserted facts. Coverage warnings identify omitted predicates and unsupported property definitions. The read itself reports `validation: "not-run"`. The [validation operation](src/application/use-cases/validate-ontology/validate-ontology.ts) returns a separate report for an exact snapshot.
