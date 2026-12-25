import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, mkdir, open, rename, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Result } from "../../application/execution/result.js";
import type { LoadError, OntologyRevisionSource, OntologyStore, OntologySnapshot, Revision, SaveError } from "../../application/ports/ontology-repository.js";
import { LatticeError } from "../../domain/errors.js";

const readFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

async function fileRevision({ target }: { readonly target: string }) {
  const handle = await open(target, readFlags);
  try {
    if (!(await handle.stat()).isFile()) throw new LatticeError({ code: "MODEL_READ_FAILED" });
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}

export class FileOntologyRepository implements OntologyStore, OntologyRevisionSource {
  private readonly modelDir: string;

  constructor({ modelDir }: { readonly modelDir: string }) {
    this.modelDir = modelDir;
  }

  async currentRevision(): Promise<Result<Revision, LoadError>> {
    try {
      if (!(await lstat(this.modelDir)).isDirectory()) {
        return { ok: false, error: new LatticeError({ code: "MODEL_READ_FAILED" }) };
      }
      return { ok: true, value: await fileRevision({ target: join(this.modelDir, "ontology.ttl") }) };
    } catch (cause) {
      const missing = cause instanceof Error && "code" in cause && cause.code === "ENOENT";
      return { ok: false, error: new LatticeError({ code: missing ? "MODEL_MISSING" : "MODEL_READ_FAILED", cause }) };
    }
  }

  async saveIfCurrent({ document, expectedRevision }: {
    readonly document: string;
    readonly expectedRevision: Revision;
  }): Promise<Result<Revision, SaveError>> {
    const target = join(this.modelDir, "ontology.ttl");
    const lock = join(this.modelDir, ".ontology.ttl.lock");
    const temporary = join(this.modelDir, `.ontology-${randomUUID()}.tmp`);
    const bytes = Buffer.from(document, "utf8");
    const revision = createHash("sha256").update(bytes).digest("hex");
    let locked = false;
    let created = false;
    try {
      if (!(await lstat(this.modelDir)).isDirectory()) {
        return { ok: false, error: new LatticeError({ code: "MODEL_READ_FAILED" }) };
      }
      await mkdir(lock, { mode: 0o700 });
      locked = true;
      const current = await lstat(target);
      if (!current.isFile()) return { ok: false, error: new LatticeError({ code: "MODEL_READ_FAILED" }) };
      await access(target, constants.W_OK);
      const handle = await open(temporary, "wx", 0o600);
      created = true;
      try {
        await handle.writeFile(bytes);
        await handle.chmod(current.mode & 0o777);
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Cooperating writers hold the lock. Check host-side edits just before replacement.
      if (await fileRevision({ target }) !== expectedRevision) {
        return { ok: false, error: new LatticeError({ code: "REVISION_CONFLICT" }) };
      }
      await rename(temporary, target);
      created = false;
      return { ok: true, value: revision };
    } catch (cause) {
      const busy = !locked && cause instanceof Error && "code" in cause && cause.code === "EEXIST";
      return { ok: false, error: new LatticeError({ code: busy ? "MODEL_LOCKED" : "SAVE_FAILED", cause }) };
    } finally {
      if (created) await unlink(temporary).catch(() => console.error("Could not remove the temporary ontology file."));
      if (locked) await rmdir(lock).catch(() => console.error("Could not release the ontology lock."));
    }
  }

  async load(input?: { readonly maxBytes: number }): Promise<Result<OntologySnapshot, LoadError>> {
    let bytes: Buffer;
    try {
      if (!(await lstat(this.modelDir)).isDirectory()) {
        return { ok: false, error: new LatticeError({ code: "MODEL_READ_FAILED" }) };
      }
      const handle = await open(join(this.modelDir, "ontology.ttl"), readFlags);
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
