import type { LatticeError, LatticeErrorCode } from "../../domain/errors.js";

export type Result<Value, ErrorCode extends LatticeErrorCode> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: LatticeError<ErrorCode> };
