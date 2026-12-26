import { DataFactory, Parser, type ParserOptions, type Quad, type Token } from "n3";

// N3 2.x supports synchronous token observers. @types/n3 still describes 1.x.
export interface SourceToken extends Token {
  readonly start: number;
  readonly end: number;
}
interface TokenParser {
  parse(input: string, observers: { onToken(token: SourceToken): void }): Quad[];
}

export function sourceParser({ observe }: { readonly observe?: (quad: Quad) => void }) {
  // Use two separate, deterministic namespaces for labelled and generated blank nodes.
  let generated = 0;
  const options: ParserOptions = {
    format: "text/turtle",
    blankNodePrefix: "_:label_",
    factory: {
      ...DataFactory,
      blankNode: name => DataFactory.blankNode(name ?? "generated_" + generated++),
      quad(...terms) {
        const quad = DataFactory.quad(...terms);
        observe?.(quad);
        return quad;
      },
    },
  };
  return new Parser(options) as Parser & TokenParser;
}

export function isName(token: SourceToken | undefined) {
  return token?.type === "IRI" || token?.type === "prefixed";
}
