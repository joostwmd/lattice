import type { Quad } from "n3";
import { sourceParser } from "./source-parser.js";
import type { Result } from "../../application/execution/result.js";
import type { ParseError, RdfStatement, TurtleParser } from "../../application/ports/turtle-parser.js";
import { LatticeError } from "../../domain/errors.js";

function absoluteIri({ value }: { readonly value: string }): string {
  if (!/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) throw new LatticeError({ code: "UNSUPPORTED_MODEL" });
  return value;
}

function resource({ term }: { readonly term: Quad["subject"] }): RdfStatement["subject"] {
  if (term.termType === "NamedNode") return { kind: "iri", value: absoluteIri(term) };
  if (term.termType === "BlankNode") return { kind: "blank", value: term.value };
  throw new LatticeError({ code: "UNSUPPORTED_MODEL" });
}

function toStatement(quad: Quad): RdfStatement {
  const { subject, predicate, object, graph } = quad;
  if (graph.termType !== "DefaultGraph" || predicate.termType !== "NamedNode") {
    throw new LatticeError({ code: "UNSUPPORTED_MODEL" });
  }
  if (object.termType === "Literal" && "direction" in object && object.direction) {
    throw new LatticeError({ code: "UNSUPPORTED_MODEL" });
  }
  return {
    subject: resource({ term: subject }),
    predicate: absoluteIri(predicate),
    object: object.termType === "Literal"
      ? { kind: "literal", value: object.value, datatype: absoluteIri(object.datatype), language: object.language }
      : resource({ term: object }),
  };
}

export class N3TurtleParser implements TurtleParser {
  parse({ document }: { readonly document: string }): Result<readonly RdfStatement[], ParseError> {
    let quads: Quad[];
    try {
      quads = sourceParser({}).parse(document);
    } catch (cause) {
      return { ok: false, error: new LatticeError({ code: "INVALID_TURTLE", cause }) };
    }
    try {
      return { ok: true, value: quads.map(toStatement) };
    } catch (cause) {
      if (cause instanceof LatticeError && cause.code === "UNSUPPORTED_MODEL") {
        return { ok: false, error: cause };
      }
      throw cause;
    }
  }
}
