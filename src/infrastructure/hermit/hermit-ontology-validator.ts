import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { Result } from "../../application/execution/result.js";
import {
  maxValidationBytes, validationReportSchema, type OntologyValidator, type ValidationReport, type ValidatorError,
} from "../../application/ports/ontology-validator.js";
import { LatticeError } from "../../domain/errors.js";

const executeFile = promisify(execFile);
const protocolVersion = z.literal(1);
const responseSchema = z.discriminatedUnion("outcome", [
  z.strictObject({ protocolVersion, outcome: z.literal("completed"), report: validationReportSchema.refine(
    report => report.consistency !== "passed" || report.inferences !== undefined,
  ) }),
  z.strictObject({ protocolVersion, outcome: z.literal("rejected"), code: z.enum(["INVALID_TURTLE", "UNSUPPORTED_MODEL", "IMPORTS_DISABLED"]) }),
]);

export class HermitOntologyValidator implements OntologyValidator {
  private running = false;
  constructor(private readonly options: { readonly java?: string; readonly timeoutMs?: number } = {}) {}

  async check({ document }: { readonly document: string }): Promise<Result<ValidationReport, ValidatorError>> {
    if (Buffer.byteLength(document) > maxValidationBytes) return { ok: false, error: new LatticeError({ code: "MODEL_TOO_LARGE" }) };
    if (this.running) return { ok: false, error: new LatticeError({ code: "VALIDATOR_BUSY" }) };
    this.running = true;
    try {
      const invocation = executeFile(this.options.java ?? "java", [
        "-Xmx256m", "-XX:MaxMetaspaceSize=96m", "-XX:ActiveProcessorCount=2",
        "-Djavax.xml.accessExternalDTD=", "-Djavax.xml.accessExternalSchema=",
        "-cp", "/opt/lattice/validator/*:/opt/lattice/validator/lib/*", "lattice.ValidatorMain",
      ], {
        encoding: "buffer", signal: AbortSignal.timeout(this.options.timeoutMs ?? 15000),
        killSignal: "SIGKILL", maxBuffer: 256 * 1024,
      });
      // The process may exit before reading stdin. Its exit status is authoritative.
      invocation.child.stdin!.on("error", () => {});
      invocation.child.stdin!.end(JSON.stringify({ protocolVersion: 1, operation: "validate", turtle: document }));
      const { stdout } = await invocation;
      const response = responseSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(stdout)));
      if (response.outcome === "rejected") return { ok: false, error: new LatticeError({ code: response.code }) };
      return { ok: true, value: response.report };
    } catch (cause) {
      const processCode = cause instanceof Error && "code" in cause ? cause.code : undefined;
      let code: ValidatorError = "VALIDATOR_FAILED";
      if (processCode === "ENOENT") code = "VALIDATOR_UNAVAILABLE";
      if (processCode === "ABORT_ERR") code = "VALIDATOR_TIMEOUT";
      return { ok: false, error: new LatticeError({ code, cause }) };
    } finally {
      this.running = false;
    }
  }
}
