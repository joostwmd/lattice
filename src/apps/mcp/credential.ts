import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

interface CredentialOptions {
  readonly token: string | undefined;
  readonly tokenFile: string | undefined;
  readonly modelDir: string;
  readonly webDir: string;
}

export function resolveCredential({ token, tokenFile, modelDir, webDir }: CredentialOptions) {
  if (token) {
    if (/\s/.test(token)) throw new Error("LATTICE_MCP_TOKEN must be a single bearer token.");
    return { token };
  }
  const directory = realpathSync(tokenFile ? dirname(resolve(tokenFile)) : tmpdir());
  for (const root of [modelDir, webDir]) {
    let protectedDir = resolve(root);
    try {
      protectedDir = realpathSync(protectedDir);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    const path = relative(protectedDir, directory);
    if (path !== ".." && !path.startsWith(`..${sep}`)) {
      throw new Error("Store LATTICE_MCP_TOKEN_FILE outside the model directory and web assets.");
    }
  }
  const generated = randomBytes(32).toString("base64url");
  if (!tokenFile) {
    const file = join(mkdtempSync(join(directory, "lattice-")), "mcp-token");
    writeFileSync(file, `${generated}\n`, { flag: "wx", mode: 0o600 });
    return { token: generated, file };
  }
  const file = resolve(tokenFile);
  const temporary = join(directory, `.lattice-token-${randomUUID()}`);
  writeFileSync(temporary, `${generated}\n`, { flag: "wx", mode: 0o600 });
  try {
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
  return { token: generated, file };
}
