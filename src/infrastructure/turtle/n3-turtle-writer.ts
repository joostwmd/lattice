import { createHash } from "node:crypto";
import { DataFactory, Writer } from "n3";
import type { AssertionTerm, EditResult, TurtleEdit, TurtleWriter } from "../../application/ports/turtle-parser.js";
import { LatticeError } from "../../domain/errors.js";
import { removeAssertion } from "./remove-assertion.js";

export class N3TurtleWriter implements TurtleWriter {
  edit({ document, added, removed }: TurtleEdit): EditResult {
    try {
      let source = document;
      for (const assertion of removed) source = removeAssertion({ document: source, removed: assertion });
      const { namedNode, quad } = DataFactory;
      const writer = new Writer({ format: "Turtle" });
      function term(input: AssertionTerm) {
        switch (input.kind) {
          case "iri": return namedNode(input.value);
          case "literal": return DataFactory.literal(input.value, input.datatype ? namedNode(input.datatype) : undefined);
          case "list": return writer.list(input.items.map(iri => namedNode(iri)));
        }
      }
      const triples = added.map(({ subject, predicate, object }) => quad(
        namedNode(subject), namedNode(predicate),
        object.kind === "blank" ? writer.blank(object.fields.map(field => ({
          predicate: namedNode(field.predicate), object: term(field.object),
        }))) : term(object),
      ));
      // Inline anonymous expressions avoid collisions with labels in the original document.
      const suffix = writer.quadsToString(triples);
      const candidate = source && suffix ? source + "\n" + suffix : source + suffix;
      const revision = createHash("sha256").update(candidate, "utf8").digest("hex");
      return { ok: true, value: { document: candidate, revision } };
    } catch (cause) {
      return { ok: false, error: new LatticeError({ code: removed.length ? "UNSUPPORTED_EDIT" : "UNSUPPORTED_MODEL", cause }) };
    }
  }
}
