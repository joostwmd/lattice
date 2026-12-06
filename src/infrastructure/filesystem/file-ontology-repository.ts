import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";
import { join } from "node:path";
import type { Result } from "../../application/execution/result.js";
import type { LoadError, OntologyRepository, OntologySnapshot } from "../../application/ports/ontology-repository.js";
import { LatticeError } from "../../domain/errors.js";

export class FileOntologyRepository implements OntologyRepository {
  private readonly modelDir: string;

  constructor({ modelDir }: { readonly modelDir: string }) {
    this.modelDir = modelDir;
  }

  async load(input?: { readonly maxBytes: number }): Promise<Result<OntologySnapshot, LoadError>> {
    let bytes: Buffer;
    try {
      if (!(await lstat(this.modelDir)).isDirectory()) {
        return { ok: false, error: new LatticeError({ code: "MODEL_READ_FAILED" }) };
      }
      const handle = await open(
        join(this.modelDir, "ontology.ttl"),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        if (!(await handle.stat()).isFile()) {
          return { ok: false, error: new LatticeError({ code: "MODEL_READ_FAILED" }) };
        }
        if (input) {
          const chunks: Buffer[] = [];
          let length = 0;
          for await (const chunk of handle.createReadStream({ autoClose: false, end: input.maxBytes })) {
            length += chunk.length;
            if (length > input.maxBytes) return { ok: false, error: new LatticeError({ code: "MODEL_TOO_LARGE" }) };
            chunks.push(chunk);
          }
          bytes = Buffer.concat(chunks, length);
        } else {
          bytes = await handle.readFile();
        }
      } finally {
        await handle.close();
      }
    } catch (cause) {
      const missing = cause instanceof Error && "code" in cause && cause.code === "ENOENT";
      const code = missing ? "MODEL_MISSING" : "MODEL_READ_FAILED";
      return { ok: false, error: new LatticeError({ code, cause }) };
    }

    const revision = createHash("sha256").update(bytes).digest("hex");
    try {
      // Retain a leading BOM in the snapshot so its text round-trips to the hashed bytes.
      const document = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      return { ok: true, value: { document, revision } };
    } catch (cause) {
      return { ok: false, error: new LatticeError({ code: "INVALID_UTF8", cause }) };
    }
  }
}
