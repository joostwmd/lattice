import { DataFactory, Writer } from "n3";
import type { Result } from "../../application/execution/result.js";
import type { Assertion, ParseError, TurtleWriter } from "../../application/ports/turtle-parser.js";
import { LatticeError } from "../../domain/errors.js";

export class N3TurtleWriter implements TurtleWriter {
  append({ document, assertions }: {
    readonly document: string;
    readonly assertions: readonly Assertion[];
  }): Result<string, ParseError> {
    try {
      const { literal, namedNode, quad } = DataFactory;
      const triples = assertions.map(({ subject, predicate, object }) => quad(
        namedNode(subject), namedNode(predicate),
        object.kind === "iri" ? namedNode(object.value) : literal(object.value),
      ));
      // Absolute N-Triples are valid Turtle regardless of local prefix and base directives.
      const suffix = new Writer({ format: "N-Triples" }).quadsToString(triples);
      return { ok: true, value: document + "\n" + suffix };
    } catch (cause) {
      return { ok: false, error: new LatticeError({ code: "UNSUPPORTED_MODEL", cause }) };
    }
  }
}
