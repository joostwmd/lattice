import { execFileSync } from "node:child_process";
import { copyFile, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ontologyFile = new URL("../examples/online-store/.lattice/ontology.ttl", import.meta.url);
const composeFile = new URL("../docker/compose.yaml", import.meta.url);
const skillFile = new URL("../skills/lattice-discovery/SKILL.md", import.meta.url);
const defaultDestination = fileURLToPath(new URL("../.dev/online-store/", import.meta.url));

async function createProject({ destination }: { readonly destination: string }): Promise<void> {
  await mkdir(dirname(destination), { recursive: true });
  // Claim a new directory before copying anything. Existing projects are never updated.
  await mkdir(destination);
  try {
    await mkdir(join(destination, ".lattice"));
    await writeFile(join(destination, ".gitignore"), ".lattice/.validation-cache.json*\n");
    await copyFile(composeFile, join(destination, "compose.yaml"));
    await copyFile(ontologyFile, join(destination, ".lattice/ontology.ttl"));
    const skill = ".agents/skills/lattice-discovery/SKILL.md";
    await mkdir(dirname(join(destination, skill)), { recursive: true });
    await copyFile(skillFile, join(destination, skill));
    const options = { cwd: destination, stdio: "pipe" } as const;
    execFileSync("git", ["init", "-b", "main"], options);
    execFileSync("git", ["add", "--", ".gitignore", "compose.yaml", ".lattice/ontology.ttl", skill], options);
    execFileSync("git", [
      "-c", "user.name=Lattice demo", "-c", "user.email=demo@lattice.local",
      "-c", "commit.gpgSign=false", "commit", "-m", "Seed the online store",
    ], options);
  } catch (cause) {
    await rm(destination, { recursive: true, force: true });
    throw cause;
  }
}

const args = process.argv.slice(2);
if (args.length > 1 || args[0]?.startsWith("-") || args[0] === "") {
  console.error("Usage: bun run demo [new-directory]");
  process.exitCode = 2;
} else {
  const destination = resolve(args[0] ?? defaultDestination);
  try {
    await createProject({ destination });
    console.log(destination);
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : "Could not create the demo project.");
    process.exitCode = 1;
  }
}
