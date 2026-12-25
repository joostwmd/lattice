import type { Result } from "../execution/result.js";
import type { OntologySnapshot } from "./ontology-repository.js";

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

export type AssertionTerm = NamedNode
  | { readonly kind: "literal"; readonly value: string; readonly datatype?: string }
  | { readonly kind: "list"; readonly items: readonly string[] };

export interface Assertion {
  readonly subject: string;
  readonly predicate: string;
  readonly object: AssertionTerm | {
    readonly kind: "blank";
    readonly fields: readonly { readonly predicate: string; readonly object: AssertionTerm }[];
  };
}

export interface NamedAssertion extends Assertion {
  readonly object: NamedNode;
}

export interface TurtleEdit {
  readonly document: string;
  readonly added: readonly Assertion[];
  readonly removed: readonly NamedAssertion[];
}

export type EditResult = Result<OntologySnapshot, "UNSUPPORTED_MODEL" | "UNSUPPORTED_EDIT">;

export interface TurtleWriter {
  edit(input: TurtleEdit): EditResult;
}
