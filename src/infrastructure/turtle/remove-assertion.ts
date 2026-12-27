import { DataFactory, type Quad } from "n3";
import type { Removal } from "../../application/ports/turtle-parser.js";
import { isName, sourceParser, type SourceToken } from "./source-parser.js";

// A named triple is emitted at its terminating punctuation. Work left to right
// so repeated objects and predicates see only the separators still in use.
function discardedTokens({ tokens, matches }: {
  readonly tokens: readonly SourceToken[];
  readonly matches: ReadonlySet<number>;
}) {
  const kept: SourceToken[] = [];
  const discarded = new Set<SourceToken>();
  for (let i = 0; i < tokens.length; i++) {
    const end = tokens[i]!;
    if (!matches.has(i)) {
      kept.push(end);
      continue;
    }
    const object = kept.pop();
    if (!object) throw new Error("Missing object");
    if (object.type === "]" || object.type === ")") {
      const opening = object.type === "]" ? "[" : "(";
      let depth = 1;
      while (depth) {
        const token = kept.pop();
        if (!token) throw new Error("Incomplete blank node");
        if (token.type === object.type) depth++;
        if (token.type === opening) depth--;
        discarded.add(token);
      }
    } else if (object.type === "type" || object.type === "typeIRI") {
      const literal = kept.pop();
      if (literal?.type !== "literal") throw new Error("Expected literal");
      discarded.add(literal);
    } else if (!isName(object) && object.type !== "literal") throw new Error("Unsupported object");
    discarded.add(object);
    if (end.type === ",") {
      discarded.add(end);
      continue;
    }
    if (end.type !== ";" && end.type !== ".") throw new Error("Unsupported assertion syntax");
    if (kept.at(-1)?.type === ",") {
      discarded.add(kept.pop()!);
      kept.push(end);
      continue;
    }
    const predicate = kept.pop();
    if (!predicate || (!isName(predicate) && predicate.type !== "abbreviation")) throw new Error("Expected a named predicate");
    discarded.add(predicate);
    if (kept.at(-1)?.type === ";") {
      discarded.add(kept.pop()!);
      kept.push(end);
      continue;
    }
    // First predicate. Drop the subject only if no other predicate follows.
    while (tokens[i]?.type === ";") discarded.add(tokens[i++]!);
    if (tokens[i]?.type === ".") {
      const subject = kept.pop();
      if (!subject || (!isName(subject) && subject.type !== "]")) throw new Error("Unsupported subject");
      if (subject.type === "]") {
        let depth = 1;
        while (depth) {
          const token = kept.pop();
          if (!token) throw new Error("Incomplete inline subject");
          if (token.type === "]") depth++;
          if (token.type === "[") depth--;
          discarded.add(token);
        }
      }
      discarded.add(subject);
      discarded.add(tokens[i]!);
    } else {
      i--;
    }
  }
  return discarded;
}

function spliceTokens({ document, tokens, discarded }: {
  readonly document: string;
  readonly tokens: readonly SourceToken[];
  readonly discarded: ReadonlySet<SourceToken>;
}) {
  const lines = [0];
  for (const match of document.matchAll(/\r\n?|\n/g)) lines.push(match.index + match[0].length);
  function tokenEnd({ line, start, end, type }: SourceToken) {
    const offset = lines[line - 1]!;
    const first = offset + start;
    // N3 reports the start line but the final line's end column for long literals.
    // Work on the source since a decoded escape can itself contain a newline.
    const delimiter = document.slice(first, first + 3);
    if (type !== "literal" || (delimiter !== '"""' && delimiter !== "'''")) return offset + end;
    for (let i = first + 3; i < document.length; i++) {
      if (document[i] === "\\") i++;
      else if (document.startsWith(delimiter, i)) return i + 3;
    }
    throw new Error("Unterminated long literal");
  }
  let cursor = 0;
  const parts: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (!discarded.has(token)) continue;
    const line = lines[token.line - 1]!;
    let start = line + token.start;
    if (token.type === "typeIRI" || token.type === "type") {
      if (document.slice(start - 2, start) !== "^^") throw new Error("Unsupported datatype syntax");
      start -= 2;
    }
    let end = tokenEnd(token);
    // Merge adjacent cuts across whitespace, never across a comment.
    while (tokens[i]!.type !== "." && tokens[i + 1] && discarded.has(tokens[i + 1]!)) {
      const next = tokens[i + 1]!;
      const offset = lines[next.line - 1]!;
      if (/[^ \t\r\n]/.test(document.slice(end, offset + next.start))) break;
      end = tokenEnd(next);
      i++;
    }
    if (token.type === "," || token.type === ";") {
      while (start > cursor && /[ \t]/.test(document[start - 1]!)) start--;
    } else {
      while (end < document.length && /[ \t]/.test(document[end]!)) end++;
    }
    if (/[\r\n]/.test(document[end] ?? "")) {
      while (start > cursor && /[ \t]/.test(document[start - 1]!)) start--;
      if (start === line) end += document.startsWith("\r\n", end) ? 2 : 1;
    }
    parts.push(document.slice(cursor, start));
    cursor = end;
  }
  return parts.join("") + document.slice(cursor);
}

function targetQuad({ subject, predicate, object }: Removal) {
  const { namedNode, blankNode, literal, quad } = DataFactory;
  const term = object.kind === "iri" ? namedNode(object.value) : object.kind === "blank"
    ? blankNode(object.value) : literal(object.value, object.language || namedNode(object.datatype));
  return quad(typeof subject === "string" ? namedNode(subject) : blankNode(subject.value), namedNode(predicate), term);
}

export function removeAssertions({ document, removed }: {
  readonly document: string;
  readonly removed: readonly Removal[];
}) {
  const targets = removed.map(targetQuad);
  const tokens: SourceToken[] = [];
  const matches = new Set<number>();
  const found = new Set<Quad>();
  const parser = sourceParser({ observe: statement => {
    for (const target of targets) {
      if (!statement.equals(target)) continue;
      matches.add(tokens.length - 1);
      found.add(target);
    }
  } });
  const original = parser.parse(document, { onToken: token => tokens.push(token) });
  if (found.size !== targets.length) throw new Error("Missing assertion");
  const discarded = discardedTokens({ tokens, matches });
  const edited = spliceTokens({ document, tokens, discarded });

  // Only anonymous, unshared descendants of a removed expression belong to it.
  const children = Map.groupBy(original.filter(q => q.subject.termType === "BlankNode"), q => q.subject.value);
  const pending = targets.filter(q => q.object.termType === "BlankNode").map(q => q.object.value);
  for (const q of targets) if (q.subject.termType === "BlankNode") pending.push(q.subject.value);
  const discardedNodes = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (!id.startsWith("generated_") || discardedNodes.has(id)) throw new Error("Shared expression");
    discardedNodes.add(id);
    for (const { object } of children.get(id) ?? []) if (object.termType === "BlankNode") pending.push(object.value);
  }
  const expected = original.filter(q => !targets.some(t => q.equals(t))
    && !(q.subject.termType === "BlankNode" && discardedNodes.has(q.subject.value)));
  if (expected.some(q => q.object.termType === "BlankNode" && discardedNodes.has(q.object.value))) {
    throw new Error("Shared expression");
  }
  // Removing an inline expression renumbers subsequent parser-generated nodes.
  // Compare the surviving graph in source order under a bijective relabelling.
  const labels = new Map<string, string>();
  const taken = new Set<string>();
  function same({ before, after }: { readonly before: Quad["object"]; readonly after: Quad["object"] }) {
    if (before.termType !== "BlankNode" || !before.value.startsWith("generated_")) return before.equals(after);
    if (after.termType !== "BlankNode" || !after.value.startsWith("generated_")) return false;
    if (labels.has(before.value)) return labels.get(before.value) === after.value;
    if (taken.has(after.value)) return false;
    labels.set(before.value, after.value);
    taken.add(after.value);
    return true;
  }
  const actual = sourceParser({}).parse(edited);
  if (actual.length !== expected.length || actual.some((q, index) => {
    const prior = expected[index]!;
    return !q.predicate.equals(prior.predicate) || !same({ before: prior.subject, after: q.subject })
      || !same({ before: prior.object, after: q.object });
  })) throw new Error("Unexpected RDF changes");
  return edited;
}
