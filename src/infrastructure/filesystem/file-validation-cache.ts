import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Result } from "../../application/execution/result.js";
import type { CachedValidation, ValidationCache } from "../../application/ports/validation-cache.js";
import { validationReportSchema, type ValidationReport } from "../../application/ports/ontology-validator.js";
import { LatticeError } from "../../domain/errors.js";

// Bump the format whenever the validation policy or extraction algorithm changes.
const engine = "owlapi-5.1.20/hermit-1.4.5.519/lattice-v3";
const file = ".validation-cache.json";
const limit = 512 * 1024;
const schema = z.strictObject({
  engine: z.literal(engine), revision: z.string().regex(/^[0-9a-f]{64}$/),
  report: validationReportSchema.refine(report => report.consistency !== "passed" || !!report.inferences),
  checksum: z.string(),
});

export class FileValidationCache implements ValidationCache {
  constructor(private readonly location: { readonly modelDir: string }) {}

  async load({ revision }: { readonly revision: string }): Promise<Result<ValidationReport | null, "CACHE_UNAVAILABLE">> {
    const miss = { ok: true, value: null } as const;
    try {
      const { modelDir } = this.location;
      if (!(await lstat(modelDir)).isDirectory()) return miss;
      const handle = await open(join(modelDir, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > limit) return miss;
        const bytes = Buffer.alloc(stat.size);
        if ((await handle.read(bytes)).bytesRead !== stat.size) return miss;
        const parsed = schema.safeParse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
        if (!parsed.success || parsed.data.revision !== revision || bytes.toString() !== serialize(parsed.data)) return miss;
        return { ok: true, value: parsed.data.report };
      } finally {
        await handle.close();
      }
    } catch (cause) {
      if (cause instanceof SyntaxError || (cause instanceof Error && "code" in cause && cause.code === "ENOENT")) return miss;
      return { ok: false, error: new LatticeError({ code: "CACHE_UNAVAILABLE", cause }) };
    }
  }

  async save(input: CachedValidation): Promise<Result<void, "CACHE_UNAVAILABLE">> {
    const { modelDir } = this.location;
    const temporary = join(modelDir, file + "." + randomUUID() + ".tmp");
    let created = false;
    try {
      const contents = serialize(input);
      if (Buffer.byteLength(contents) > limit || !(await lstat(modelDir)).isDirectory()) {
        return { ok: false, error: new LatticeError({ code: "CACHE_UNAVAILABLE" }) };
      }
      const handle = await open(temporary, "wx", 0o600);
      created = true;
      try {
        await handle.writeFile(contents, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, join(modelDir, file));
      created = false;
      return { ok: true, value: undefined };
    } catch (cause) {
      return { ok: false, error: new LatticeError({ code: "CACHE_UNAVAILABLE", cause }) };
    } finally {
      if (created) await unlink(temporary).catch(() => console.error("Could not clean up the report cache."));
    }
  }
}

function serialize({ revision, report }: CachedValidation) {
  // Schema parsing fixes field order. The runner sorts results before imposing its bounds.
  const fields = { engine, revision, report: validationReportSchema.parse(report) };
  const checksum = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
  return JSON.stringify({ ...fields, checksum }) + "\n";
}
