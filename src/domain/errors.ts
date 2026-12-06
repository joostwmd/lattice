const messages = {
  INVALID_USE_CASE_INPUT: "The input does not match the use case schema.",
  MODEL_MISSING: "The ontology file is missing.",
  INVALID_UTF8: "The ontology file contains invalid UTF-8.",
  MODEL_READ_FAILED: "The ontology file could not be read.",
  INVALID_TURTLE: "The ontology document contains malformed Turtle.",
  UNSUPPORTED_MODEL: "The document requires an explicit base IRI or uses unsupported RDF terms.",
  READ_ONTOLOGY_FAILED: "The ontology read failed unexpectedly.",
} as const;

export type LatticeErrorCode = keyof typeof messages;

interface LatticeErrorArgs<Code extends LatticeErrorCode> {
  readonly code: Code;
  readonly cause?: unknown;
}

export class LatticeError<Code extends LatticeErrorCode = LatticeErrorCode> extends Error {
  readonly code: Code;

  constructor(args: LatticeErrorArgs<Code>) {
    super(messages[args.code], args);
    this.name = "LatticeError";
    this.code = args.code;
  }

  toJSON() {
    return { code: this.code, message: this.message };
  }
}
