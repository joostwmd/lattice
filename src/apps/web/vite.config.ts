import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const webRoot = fileURLToPath(new URL("./", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": webRoot } },
  build: {
    outDir: fileURLToPath(new URL("../../../dist/web/", import.meta.url)),
    emptyOutDir: true,
  },
});
