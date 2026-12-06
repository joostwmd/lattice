# Lattice

Lattice keeps a project's intended business model in Git. Its read CLI loads the project's ontology and prints the asserted class relationships as JSON.

## Development

Use Bun 1.4.4 and Node.js 24 or newer. From this directory run

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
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

## M1 read path

| Location | Responsibility |
| --- | --- |
| `apps/cli/main.ts` | Select the project, construct the adapters, invoke the typed read use case and print the result. |
| `src/application/` | Read contract, repository port, and projection of asserted relationships. |
| `src/domain/` | Shared ontology vocabulary, including exact class IRI identity. |
| `src/infrastructure/filesystem/` | Load `ontology.ttl` once, hash the bytes with SHA-256, then strictly decode UTF-8. |
| `src/infrastructure/turtle/` | Parse Turtle and keep parser-specific terms inside the adapter. |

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

The [read operation](src/application/use-cases/read-ontology/read-ontology.ts) takes a repository and Turtle parser through [application-owned ports](src/application/ports/). Its mapper includes named classes and named endpoints of explicit subclass and disjointness statements. It reports omitted predicates in coverage warnings. The local Docker image and disposable-project workflow remain for M1.
