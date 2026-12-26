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
  | { readonly kind: "list"; readonly items: readonly (string | AssertionTerm)[] }
  | { readonly kind: "blank"; readonly fields: readonly { readonly predicate: string; readonly object: AssertionTerm }[] };

export interface Assertion {
  readonly subject: string | Extract<AssertionTerm, { kind: "blank" }>;
  readonly predicate: string;
  readonly object: AssertionTerm;
}

export interface NamedAssertion extends Assertion {
  readonly subject: string;
  readonly object: NamedNode;
}

// The parser assigns stable blank labels scoped to this exact source document.
export interface Removal {
  readonly subject: string | BlankNode;
  readonly predicate: string;
  readonly object: RdfStatement["object"];
}

export interface Rename {
  readonly iri: string;
  readonly newIri: string;
}

export interface TurtleEdit {
  readonly rename?: Rename;
  readonly document: string;
  readonly added: readonly Assertion[];
  readonly removed: readonly Removal[];
}

export type EditResult = Result<OntologySnapshot, "UNSUPPORTED_MODEL" | "UNSUPPORTED_EDIT">;

export interface TurtleWriter {
  edit(input: TurtleEdit): EditResult;
}
