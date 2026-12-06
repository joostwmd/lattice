# Lattice

Lattice reads a project's Turtle ontology, shows its asserted class relationships on a read-only canvas, and checks its logic on demand with OWLAPI and HermiT. A local Docker image includes the React Flow and shadcn/ui canvas, an authenticated MCP endpoint for a coding agent, and a one-shot CLI.

## Run the online store in Docker

From this checkout, run

```sh
docker compose -f docker/compose.dev.yaml up --build -d
```

Open [the canvas](http://127.0.0.1:4310). Compose builds `lattice:dev` and mounts `examples/online-store/.lattice/` read-only at `/model`. Edit `ontology.ttl` on the host. The next read sees the file directly, including edits made by replacing it on save. The canvas refreshes automatically and shows a read error if an edit breaks Turtle syntax.

Read the same revision through the CLI or the browser's JSON endpoint.

```sh
docker compose -f docker/compose.dev.yaml run --rm --no-deps lattice read
curl -sS http://127.0.0.1:4310/api/model
```

The server publishes one loopback port. To stop the checkout's instance, use `docker compose -f docker/compose.dev.yaml down`. The model stays on the host. Set `LATTICE_HOST_PORT` when running several projects and use that port in the client URLs.

### Validate the mounted ontology

Run a check inside the running instance. The image includes Java 17, OWLAPI 5.1.20, and HermiT 1.4.5.519.

```sh
docker compose -f docker/compose.dev.yaml exec -T lattice lattice validate
```

To check a specific revision, append `--expected-revision <sha256>`. Lattice hashes the original file bytes, checks that revision, and passes the same snapshot to a fresh Java process. A completed report carries the revision, OWL 2 DL profile status, consistency status, class satisfiability status, and findings. An inconsistent ontology skips the class check. An unsatisfiable named class can occur in an otherwise consistent ontology. The CLI writes completed reports to stdout and exits 0 when all stages pass, or 1 for findings. Input and runner failures produce a JSON error on stderr. Invalid command arguments exit 2.

Validation accepts self-contained Turtle with absolute IRIs or an explicit base. Imports, SWRL rules, and unsupported datatypes are rejected. The input limit is 1 MiB. The server runs one validator at a time, with a 15-second deadline, a 256 MiB JVM heap, and a 256 KiB limit on each output stream. The canvas shows the latest MCP validation for the displayed revision. Select a flagged class in the inspector to focus its node. A host edit clears the displayed finding on the next poll. Reports live in server memory and reset on restart. The standalone CLI returns its report to the terminal.

To run the reasoning fixtures against the built image:

```sh
bun tests/infrastructure/hermit/docker-check.ts lattice:dev
```

### Connect a coding agent

The Streamable HTTP endpoint is `http://127.0.0.1:4310/mcp`. Call `read_ontology` with `{}` to obtain the project and current SHA-256 revision. Call `validate_ontology` with `{}` or `{"expectedRevision":"<sha256>"}` for the validation report. A completed check returns structured findings, including when a logical stage fails. The server requires a bearer token. By default it generates one on startup in a private file held in container memory.

For Codex, run these commands from the Lattice checkout and launch the harness from the same shell. In a standalone project, omit `-f docker/compose.dev.yaml` and use the project's port.

```sh
export LATTICE_AGENT_TOKEN="$(docker compose -f docker/compose.dev.yaml exec -T lattice cat /run/lattice/mcp-token)"
codex mcp add lattice-online-store --url http://127.0.0.1:4310/mcp --bearer-token-env-var LATTICE_AGENT_TOKEN
```

After restarting the container, refresh the variable before starting the harness. For a stable credential, set `LATTICE_MCP_TOKEN` before starting Compose and give the harness the same value in `LATTICE_AGENT_TOKEN`. Use a distinct server name and URL for each project.

### Try a standalone project

After building the image, create a disposable Git repository. The command requires a new destination and defaults to `.dev/online-store/`.

```sh
bun run demo
cd .dev/online-store
LATTICE_HOST_PORT=4311 docker compose up -d
```

Open [the disposable store](http://127.0.0.1:4311). Edit `.lattice/ontology.ttl` and inspect the change with `git diff`. To run the local image against another project, copy [docker/compose.yaml](docker/compose.yaml) next to that project's `.lattice/` directory, set `LATTICE_PROJECT_NAME`, and run `docker compose up -d` there.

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
| `src/apps/api/` | Start the project’s Bun listener, serve the canvas and model route, and mount MCP. |
| `src/apps/mcp/` | Authenticate the Hono endpoint and expose read and validate as MCP tools. |
| `src/apps/web/` | Private Bun workspace for the canvas, including React dependencies, shadcn components and Vite configuration. The root `bun run build:web` delegates to this workspace and writes `dist/web/`. |
| `docker/` | Build and run the local image. The developer Compose file extends the standalone runtime definition. |
| `src/application/` | Read and validation use cases, outbound ports, revision checks and the asserted projection. |
| `src/domain/` | Shared ontology vocabulary, including exact class IRI identity. |
| `src/infrastructure/filesystem/` | Load `ontology.ttl` once, hash the bytes with SHA-256, then strictly decode UTF-8. |
| `src/infrastructure/hermit/` | Bounded Java subprocess adapter. The flat `runner/` directory holds its Maven manifest and Java entry point. |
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

The [read operation](src/application/use-cases/read-ontology/read-ontology.ts) takes a repository and Turtle parser through [application-owned ports](src/application/ports/). Its mapper includes named classes and named endpoints of explicit subclass and disjointness statements. It reports omitted predicates in coverage warnings. The read itself reports `validation: "not-run"`. The [validation operation](src/application/use-cases/validate-ontology/validate-ontology.ts) returns a separate report for an exact snapshot.
