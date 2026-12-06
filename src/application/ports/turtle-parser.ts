import type { Result } from "../execution/result.js";

interface NamedNode {
  readonly kind: "iri";
  readonly value: string;
}

interface BlankNode {
  readonly kind: "blank";
  readonly value: string;
}

interface Literal {
  readonly kind: "literal";
  readonly value: string;
  readonly datatype: string;
  readonly language?: string;
}

export interface RdfStatement {
  readonly subject: NamedNode | BlankNode;
  readonly predicate: string;
  readonly object: NamedNode | BlankNode | Literal;
}

export type ParseError = "INVALID_TURTLE" | "UNSUPPORTED_MODEL";

export interface TurtleParser {
  parse(input: { readonly document: string }): Result<readonly RdfStatement[], ParseError>;
}
