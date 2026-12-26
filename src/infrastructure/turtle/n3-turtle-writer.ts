import { createHash } from "node:crypto";
import { DataFactory, Writer, type Quad } from "n3";
import type { AssertionTerm, EditResult, TurtleEdit, TurtleWriter } from "../../application/ports/turtle-parser.js";
import { LatticeError } from "../../domain/errors.js";
import { renameEntity } from "./rename-entity.js";
import { removeAssertions } from "./remove-assertion.js";

export class N3TurtleWriter implements TurtleWriter {
  edit({ document, added, removed, rename }: TurtleEdit): EditResult {
    try {
      let source = document;
      if (removed.length) source = removeAssertions({ document: source, removed });
      if (rename) source = renameEntity({ document: source, rename });
      const { namedNode, quad } = DataFactory;
      const writer = new Writer({ format: "Turtle" });
      function term(input: AssertionTerm): Quad["object"] {
        switch (input.kind) {
          case "iri": return namedNode(input.value);
          case "literal": return DataFactory.literal(input.value, input.datatype ? namedNode(input.datatype) : undefined);
          case "list": return writer.list(input.items.map(item => typeof item === "string" ? namedNode(item) : term(item)));
          case "blank": return writer.blank(input.fields.map(field => ({
            predicate: namedNode(field.predicate), object: term(field.object),
          })));
        }
      }
      const triples = added.map(({ subject, predicate, object }) => quad(
        typeof subject === "string" ? namedNode(subject) : writer.blank(subject.fields.map(field => ({
          predicate: namedNode(field.predicate), object: term(field.object),
        }))), namedNode(predicate),
        term(object),
      ));
      // Inline anonymous expressions avoid collisions with labels in the original document.
      const suffix = writer.quadsToString(triples);
      const candidate = source && suffix ? source + "\n" + suffix : source + suffix;
      const revision = createHash("sha256").update(candidate, "utf8").digest("hex");
      return { ok: true, value: { document: candidate, revision } };
    } catch (cause) {
      return { ok: false, error: new LatticeError({ code: removed.length || rename ? "UNSUPPORTED_EDIT" : "UNSUPPORTED_MODEL", cause }) };
    }
  }
}
