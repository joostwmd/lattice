import { DataFactory, type Quad } from "n3";
import type { Rename } from "../../application/ports/turtle-parser.js";
import { isName, sourceParser, type SourceToken } from "./source-parser.js";

export function renameEntity({ document, rename }: { readonly document: string; readonly rename: Rename }) {
  const tokens: SourceToken[] = [];
  const original = sourceParser({}).parse(document, { onToken: token => tokens.push(token) });
  const prefixes = new Map<string, string>();
  const lines = [0];
  for (const match of document.matchAll(/\r\n?|\n/g)) lines.push(match.index + match[0].length);
  const parts: string[] = [];
  let cursor = 0;
  for (const [i, token] of tokens.entries()) {
    if (!isName(token)) continue;
    const previous = tokens[i - 1];
    if (previous?.type === "prefix") {
      prefixes.set(previous.value ?? "", token.value ?? "");
      continue;
    }
    if (previous?.type.toLowerCase().endsWith("base")) continue;
    const iri = token.type === "IRI" ? token.value : (prefixes.get(token.prefix ?? "") ?? "") + (token.value ?? "");
    if (iri !== rename.iri) continue;
    const offset = lines[token.line - 1]!;
    parts.push(document.slice(cursor, offset + token.start), "<" + rename.newIri + ">");
    cursor = offset + token.end;
  }
  const edited = parts.join("") + document.slice(cursor);
  const actual = sourceParser({}).parse(edited);
  function expected(term: Quad["object"]) {
    return term.termType === "NamedNode" && term.value === rename.iri ? DataFactory.namedNode(rename.newIri) : term;
  }
  if (!cursor || actual.length !== original.length || actual.some((q, index) => {
    const before = original[index]!;
    return !q.subject.equals(expected(before.subject)) || !q.predicate.equals(expected(before.predicate))
      || !q.object.equals(expected(before.object));
  })) throw new Error("Unexpected rename");
  return edited;
}
