import { z } from "zod";
import { validationReportSchema } from "../../../application/ports/ontology-validator.js";
import { runnerFailureCodes } from "../../../application/use-cases/validate-ontology/contract.js";

const identity = { checkId: z.uuid(), revision: z.string().regex(/^[0-9a-f]{64}$/) };

export const canvasValidationSchema = z.discriminatedUnion("state", [
  z.strictObject({ ...identity, state: z.literal("validating") }),
  z.strictObject({ ...identity, state: z.literal("completed"), report: validationReportSchema }),
  z.strictObject({ ...identity, state: z.literal("failed"), error: z.strictObject({
    code: z.enum(runnerFailureCodes), message: z.string(),
  }) }),
]);
export type CanvasValidation = z.infer<typeof canvasValidationSchema>;
