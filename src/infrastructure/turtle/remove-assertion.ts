import { DataFactory, Parser, type ParserOptions, type Quad, type Token } from "n3";
import type { NamedAssertion } from "../../application/ports/turtle-parser.js";

// N3 2.x supports synchronous token observers. @types/n3 still describes 1.x.
interface SourceToken extends Token {
  readonly start: number;
  readonly end: number;
}
interface TokenParser {
  parse(input: string, observers: { onToken(token: SourceToken): void }): Quad[];
}

function sourceParser({ observe }: { readonly observe?: (quad: Quad) => void }) {
  // Use two separate, deterministic namespaces for labelled and generated blank nodes.
  let generated = 0;
  const options: ParserOptions = {
    format: "text/turtle",
    blankNodePrefix: "_:label_",
    factory: {
      ...DataFactory,
      blankNode: name => DataFactory.blankNode(name ?? "generated_" + generated++),
      quad(...terms) {
        const quad = DataFactory.quad(...terms);
        observe?.(quad);
        return quad;
      },
    },
  };
  return new Parser(options) as Parser & TokenParser;
}

function isName(token: SourceToken | undefined) {
  return token?.type === "IRI" || token?.type === "prefixed";
}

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
    if (!object || !isName(object)) throw new Error("Expected a named object");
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
    if (!predicate || !isName(predicate)) throw new Error("Expected a named predicate");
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
      if (!subject || !isName(subject)) throw new Error("Expected a named subject");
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
  let cursor = 0;
  const parts: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (!discarded.has(token)) continue;
    const line = lines[token.line - 1]!;
    let start = line + token.start;
    let end = line + token.end;
    // Merge adjacent cuts across whitespace, never across a comment.
    while (tokens[i]!.type !== "." && tokens[i + 1] && discarded.has(tokens[i + 1]!)) {
      const next = tokens[i + 1]!;
      const offset = lines[next.line - 1]!;
      if (/[^ \t\r\n]/.test(document.slice(end, offset + next.start))) break;
      end = offset + next.end;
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

export function removeAssertion({ document, removed }: {
  readonly document: string;
  readonly removed: NamedAssertion;
}) {
  const { namedNode, quad } = DataFactory;
  const target = quad(namedNode(removed.subject), namedNode(removed.predicate), namedNode(removed.object.value));
  const tokens: SourceToken[] = [];
  const matches = new Set<number>();
  const parser = sourceParser({ observe: statement => {
    if (statement.equals(target)) matches.add(tokens.length - 1);
  } });
  const original = parser.parse(document, { onToken: token => tokens.push(token) });
  if (!matches.size) throw new Error("Missing assertion");
  const discarded = discardedTokens({ tokens, matches });
  const edited = spliceTokens({ document, tokens, discarded });

  // Reject the edit unless every other quad survives in source order.
  const expected = original.filter(statement => !statement.equals(target));
  const actual = sourceParser({}).parse(edited);
  if (actual.length !== expected.length || actual.some((statement, index) => !statement.equals(expected[index]!))) {
    throw new Error("Unexpected RDF changes");
  }
  return edited;
}
