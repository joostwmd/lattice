# Lattice

- Keep project selection at startup. Inject a project-scoped repository into the read use case.
- Place the use-case lifecycle and Result in `application/execution/`, outbound contracts in `application/ports/`, and operation-specific code in `application/use-cases/<operation>/`.
- Give each invocation its own use-case instance. Pass its schema, input and dependencies to the base constructor. Inherit `execute()` and implement `handle(parsedInput)`.
- Give Lattice-owned functions, methods and constructors one typed object with named readonly fields when they need input. Zero-input methods take zero arguments. Derive query and command types from their operation's schema.
- Keep domain types free of I/O. Application owns outbound ports and imports only inward.
- Keep filesystem and parser libraries in infrastructure. Construct the project-scoped adapters at the app entry point. The read CLI wires them directly in `apps/cli/main.ts`.
- Preserve Turtle bytes. Hash the original file contents before decoding and keep the projection read-only.
- Run `bun run typecheck` when changing the read contract. See the [README](README.md) for setup and milestone status.
