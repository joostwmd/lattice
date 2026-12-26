import { z } from "zod";
import type { Result } from "../execution/result.js";

export const maxValidationBytes = 1024 * 1024;
const iri = z.string().regex(/^[A-Za-z][A-Za-z0-9+.-]*:/);
const passed = z.literal("passed");
const failed = z.literal("failed");
const skipped = z.literal("not-run");

const axioms = z.array(z.string().min(1)).min(1).max(64).optional();
const pair = z.tuple([iri, iri]).refine(([left, right]) => left !== right);
const inferencesSchema = z.strictObject({
  subclassEdges: z.array(z.strictObject({ child: iri, parent: iri }).refine(edge => edge.child !== edge.parent)),
  equivalentPairs: z.array(pair),
  disjointPairs: z.array(pair),
  individualTypes: z.array(z.strictObject({ individual: iri, classIri: iri })),
  objectAssertions: z.array(z.strictObject({ subject: iri, propertyIri: iri, object: iri })),
  sameIndividuals: z.array(pair).optional(),
  dataAssertions: z.array(z.strictObject({ subject: iri, propertyIri: iri, value: z.string(), datatypeIri: iri })).optional(),
  truncated: z.boolean(),
}).refine(value => value.subclassEdges.length + value.equivalentPairs.length + value.disjointPairs.length +
  value.individualTypes.length + value.objectAssertions.length + (value.sameIndividuals?.length ?? 0) +
  (value.dataAssertions?.length ?? 0) <= 512);
export type Inferences = z.infer<typeof inferencesSchema>;

export const validationReportSchema = z.union([
  z.strictObject({
    profile: failed, consistency: skipped, classSatisfiability: skipped,
    findings: z.array(z.strictObject({ code: z.literal("PROFILE_VIOLATION"), rule: z.string().min(1) })).min(1),
  }),
  z.strictObject({
    profile: passed, consistency: failed, classSatisfiability: skipped,
    findings: z.tuple([z.strictObject({ code: z.literal("INCONSISTENT_ONTOLOGY"), axioms })]),
  }),
  z.strictObject({
    profile: passed, consistency: passed, classSatisfiability: passed,
    unsatisfiableClasses: z.tuple([]), findings: z.tuple([]), inferences: inferencesSchema.optional(),
  }),
  z.strictObject({
    profile: passed, consistency: passed, classSatisfiability: failed,
    unsatisfiableClasses: z.array(iri).min(1), inferences: inferencesSchema.optional(),
    findings: z.array(z.strictObject({ code: z.literal("UNSATISFIABLE_CLASS"), iri, axioms })).min(1),
  }).refine(({ findings, unsatisfiableClasses }) =>
    findings.length === unsatisfiableClasses.length && new Set(unsatisfiableClasses).size === findings.length
    && findings.every(({ iri }, index) => iri === unsatisfiableClasses[index])),
]);
export type ValidationReport = z.infer<typeof validationReportSchema>;
export type ValidatorError = "INVALID_TURTLE" | "UNSUPPORTED_MODEL" | "IMPORTS_DISABLED" | "MODEL_TOO_LARGE"
  | "VALIDATOR_BUSY" | "VALIDATOR_UNAVAILABLE" | "VALIDATOR_TIMEOUT" | "VALIDATOR_FAILED";

export interface OntologyValidator {
  check(input: { readonly document: string }): Promise<Result<ValidationReport, ValidatorError>>;
}
