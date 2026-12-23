import { createHash } from "node:crypto";
import { DataFactory, Writer } from "n3";
import type { EditResult, TurtleEdit, TurtleWriter } from "../../application/ports/turtle-parser.js";
import { LatticeError } from "../../domain/errors.js";
import { removeAssertion } from "./remove-assertion.js";

export class N3TurtleWriter implements TurtleWriter {
  edit({ document, added, removed }: TurtleEdit): EditResult {
    try {
      let source = document;
      for (const assertion of removed) source = removeAssertion({ document: source, removed: assertion });
      const { literal, namedNode, quad } = DataFactory;
      const triples = added.map(({ subject, predicate, object }) => quad(
        namedNode(subject), namedNode(predicate),
        object.kind === "iri" ? namedNode(object.value) : literal(object.value),
      ));
      // Absolute N-Triples are valid Turtle regardless of local prefix and base directives.
      const suffix = new Writer({ format: "N-Triples" }).quadsToString(triples);
      const candidate = source && suffix ? source + "\n" + suffix : source + suffix;
      const revision = createHash("sha256").update(candidate, "utf8").digest("hex");
      return { ok: true, value: { document: candidate, revision } };
    } catch (cause) {
      return { ok: false, error: new LatticeError({ code: removed.length ? "UNSUPPORTED_EDIT" : "UNSUPPORTED_MODEL", cause }) };
    }
  }
}
