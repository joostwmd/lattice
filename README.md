# Lattice

Lattice reads a project's Turtle ontology and shows its asserted class relationships on a read-only canvas. A local Docker image includes the React Flow and shadcn/ui canvas, an authenticated MCP endpoint for a coding agent, and a one-shot CLI.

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

### Connect a coding agent

The Streamable HTTP endpoint is `http://127.0.0.1:4310/mcp`. It exposes `read_ontology` with input `{}`. Its result identifies the project and the SHA-256 revision the canvas displays. The server requires a bearer token. By default it generates one on startup in a private file held in container memory.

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
| `src/apps/cli/main.ts` | Select the project, construct the adapters, invoke the typed read use case and print the result. |
| `src/apps/server/` | Serve the built assets, model endpoint and MCP tool over one HTTP listener. |
| `src/apps/web/` | Private Bun workspace for the canvas, including React dependencies, shadcn components and Vite configuration. The root `bun run build:web` delegates to this workspace and writes `dist/web/`. |
| `docker/` | Build and run the local image. The developer Compose file extends the standalone runtime definition. |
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

The [read operation](src/application/use-cases/read-ontology/read-ontology.ts) takes a repository and Turtle parser through [application-owned ports](src/application/ports/). Its mapper includes named classes and named endpoints of explicit subclass and disjointness statements. It reports omitted predicates in coverage warnings. Logical validation reports `not-run`. OWLAPI and HermiT integration is the next independent step.
