import { LatticeError } from "../errors.js";

export interface ContextDefinition {
  readonly name: string;
  readonly purpose: string;
}

export interface BoundedContext extends ContextDefinition {
  readonly reason: string;
}

export function checkContext({ name, purpose }: ContextDefinition) {
  if (!name.trim() || !purpose.trim()) throw new LatticeError({ code: "INVALID_DESIGN" });
}
