import { z } from "zod";
import { iri } from "../ontology/rule-schema.js";

const text = z.string().trim().min(1).refine(value => value.isWellFormed());
const name = text.max(120);
export const reasonSchema = text.max(2000);
export const contextFields = { name, purpose: text.max(2000) };
export const contextSchema = z.strictObject({ ...contextFields, reason: reasonSchema });
export const storedContext = contextSchema.extend({ version: z.literal(1) });

const member = z.strictObject({ iri, role: z.enum(["entity", "valueObject"]) });
const reference = z.strictObject({ targetContext: name, targetRootIri: iri });
const basic = { context: name, name, invariants: z.array(text.max(1000)).max(50) };
const members = z.array(member).max(256);
const references = z.array(reference).max(256);
export const aggregateFields = { ...basic, members: members.optional(), references: references.optional() };
export const aggregateSchema = z.strictObject({ ...aggregateFields, rootIri: z.string(), reason: reasonSchema });
export const storedAggregate = z.union([
  z.strictObject({ ...basic, reason: reasonSchema }),
  z.strictObject({ version: z.literal(2), ...aggregateFields, reason: reasonSchema }),
]);

const resource = { iri, name };
const owned = { ...resource, context: name, rootIri: iri };
const command = { ...owned, emits: z.array(iri).max(256) };
const reaction = { ...resource, eventIri: iri, commandIri: iri };
export const commandSchema = z.strictObject({ ...command, reason: reasonSchema });
export const eventSchema = z.strictObject({ ...owned, reason: reasonSchema });
export const reactionSchema = z.strictObject({ ...reaction, reason: reasonSchema });

export const designSteps = [
  z.strictObject({ kind: z.literal("migrateDesign") }),
  z.strictObject({ kind: z.enum(["defineCommand", "updateCommand"]), ...command }),
  z.strictObject({ kind: z.enum(["defineDomainEvent", "updateDomainEvent"]), ...owned }),
  z.strictObject({ kind: z.enum(["defineReaction", "updateReaction"]), ...reaction }),
  z.strictObject({ kind: z.literal("removeBehavior"), iri }),
  z.strictObject({ kind: z.literal("defineContext"), ...contextFields }),
  z.strictObject({ kind: z.literal("updateContext"), ...contextFields }),
  z.strictObject({ kind: z.literal("defineAggregate"), rootIri: iri, ...aggregateFields }),
  // Replacement is explicit. Omitting a list must never discard an existing decision.
  z.strictObject({ kind: z.literal("updateAggregate"), rootIri: iri, ...basic, members, references }),
] as const;
