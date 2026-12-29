const messages = {
  INVALID_USE_CASE_INPUT: "The input does not match the use case schema.",
  MODEL_MISSING: "The ontology file is missing.",
  INVALID_UTF8: "The ontology file contains invalid UTF-8.",
  MODEL_READ_FAILED: "The ontology file could not be read.",
  INVALID_TURTLE: "The ontology document contains malformed Turtle.",
  UNSUPPORTED_MODEL: "The document requires an explicit base IRI or uses unsupported RDF terms.",
  MODEL_TOO_LARGE: "The ontology exceeds the validation input limit.",
  IMPORTS_DISABLED: "Validation requires a self-contained ontology without imports.",
  REVISION_CONFLICT: "The ontology revision has changed. Read the current revision and retry.",
  PREVIEW_MISMATCH: "The candidate differs from the preview. Preview the change again before saving.",
  SAME_CLASS: "Choose two distinct classes for this relationship.",
  SUBCLASS_ALREADY_ASSERTED: "The exact subclass relationship is already asserted.",
  SUBCLASS_NOT_ASSERTED: "The exact subclass relationship is not asserted. Check the child and parent IRIs.",
  DISJOINT_ALREADY_ASSERTED: "These classes are already declared disjoint.",
  DISJOINT_NOT_ASSERTED: "There is no explicit disjointness assertion between these classes.",
  UNSUPPORTED_EDIT: "This edit cannot be made while preserving unrelated Turtle statements.",
  MODEL_LOCKED: "Another writer holds the model lock. Reread after it finishes.",
  SAVE_FAILED: "The ontology could not be saved. Check directory permissions and reread the model.",
  IRI_IN_USE: "The proposed IRI is already in use or reserved. Choose a new IRI.",
  UNKNOWN_INDIVIDUAL: "Use an existing named individual or add it earlier in this batch.",
  FACT_ALREADY_ASSERTED: "This fact is already asserted.",
  NOT_ASSERTED: "Choose an explicit fact or rule from the current projection.",
  ENTITY_REFERENCED: "Remove references to this entity before deleting it.",
  UNKNOWN_ENTITY: "Use an existing class, property or named individual.",
  UNKNOWN_PROPERTY: "Use a property with a supported declaration, domain and range.",
  INVALID_PROPERTY_RULE: "Choose a characteristic valid for this property or two distinct properties of the same kind.",
  INVALID_INVERSE: "Choose two distinct object properties for an inverse pair.",
  INVALID_RESTRICTION: "Check the count and use a value or target matching the property kind.",
  INVALID_EXPRESSION: "Use distinct operands, no direct self-reference, at most 128 nodes and at most 8 levels.",
  RULE_ALREADY_ASSERTED: "This ontology rule is already asserted.",
  UNKNOWN_CLASS: "The referenced class is missing. Read the model and use an existing class IRI.",
  UNSUPPORTED_DATATYPE: "Choose a supported XML Schema datatype for this property.",
  DUPLICATE_AGGREGATE: "This bounded context already has an aggregate with that name or root.",
  DUPLICATE_CONTEXT: "This context already has a purpose. Use updateContext to revise it.",
  UNKNOWN_CONTEXT: "Define this context before updating it.",
  UNKNOWN_AGGREGATE: "Choose an existing aggregate by context and root IRI.",
  UNKNOWN_DOMAIN_EVENT: "Define the event before emitting it or subscribing to it.",
  UNKNOWN_COMMAND: "Choose an existing command by its full IRI.",
  UNKNOWN_BEHAVIOR: "Choose an existing definition of the same kind by its exact IRI.",
  DUPLICATE_BEHAVIOR: "Use a unique IRI and a distinct name per kind within a context. List each emitted event once.",
  EVENT_OWNER_MISMATCH: "A command can emit only events published by its handling aggregate.",
  DUPLICATE_REACTION: "This event already triggers that command.",
  NO_LEGACY_DESIGN: "No legacy context or aggregate records remain to migrate.",
  OWNERSHIP_CONFLICT: "A type can have one entity owner or be a reusable value object within a context.",
  INVALID_AGGREGATE_REFERENCE: "Reference each existing target aggregate once. An aggregate cannot reference itself.",
  INVALID_DESIGN: "Check the Lattice annotations, context names, aggregate roots, members, references and rules in ontology.ttl.",
  CHANGE_REJECTED: "The candidate failed validation. Review the findings before proposing a change.",
  PREVIEW_ONTOLOGY_CHANGE_FAILED: "The change preview failed unexpectedly.",
  APPLY_ONTOLOGY_CHANGE_FAILED: "The change failed unexpectedly. Reread the ontology before retrying.",
  CACHE_UNAVAILABLE: "The local validation cache is unavailable.",
  VALIDATOR_BUSY: "A validation is already running. Retry after it finishes.",
  VALIDATOR_UNAVAILABLE: "The Java validator is unavailable. Use the Lattice image.",
  VALIDATOR_TIMEOUT: "The validator exceeded its time limit.",
  VALIDATOR_FAILED: "The validator failed to produce a complete report.",
  VALIDATE_ONTOLOGY_FAILED: "Ontology validation failed unexpectedly.",
  READ_ONTOLOGY_FAILED: "The ontology read failed unexpectedly.",
  TRACE_SCENARIO_FAILED: "The scenario could not be traced.",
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
