import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const mimeTypes: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

export async function serveAssets({ pathname, webDir }: {
  readonly pathname: string;
  readonly webDir: string;
}) {
  const asset = pathname === "/" ? "/index.html" : pathname;
  const mimeType = mimeTypes[extname(asset)];
  if (mimeType && /^\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(asset)) {
    try {
      const bytes = await readFile(join(webDir, asset));
      return new Response(bytes, { headers: { "Content-Type": mimeType } });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && ["ENOENT", "ENOTDIR", "EISDIR"].includes(String(error.code)))) throw error;
    }
  }
  return new Response(null, { status: 404 });
}
