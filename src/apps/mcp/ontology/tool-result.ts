import type { Result } from "../../../application/execution/result.js";
import { LatticeError, type LatticeErrorCode } from "../../../domain/errors.js";

export async function toolResult({ result, metadata, unexpectedError }: {
  readonly result: Promise<Result<object, LatticeErrorCode>>;
  readonly metadata: { readonly project: string; readonly schemaVersion?: number };
  readonly unexpectedError: LatticeErrorCode;
}) {
  try {
    const outcome = await result;
    if (!outcome.ok) return toolError({ error: outcome.error });
    const data = { ...metadata, ...outcome.value };
    return { isError: false, structuredContent: data, content: [{ type: "text" as const, text: JSON.stringify(data) }] };
  } catch (cause) {
    return toolError({ error: cause instanceof LatticeError ? cause : new LatticeError({ code: unexpectedError, cause }) });
  }
}

function toolError({ error }: { readonly error: LatticeError }) {
  const data = { error: error.toJSON() };
  return { isError: true, structuredContent: data, content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}
