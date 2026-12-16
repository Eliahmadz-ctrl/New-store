import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { publicSnapshot } from "./src/lib/storefrontSnapshot.mjs";
import { applyProductionProductCopy } from "./scripts/apply-product-copy.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Capture the existing public shop at production build time. No cookies or owner
// data are requested, and a failed capture must not silently deploy a stale default.
function storefrontSnapshot() {
  const id = "virtual:storefront-snapshot";
  return {
    name: "storefront-snapshot",
    async buildStart() {
      if (process.env.VERCEL_ENV === "production") await applyProductionProductCopy();
    },
    resolveId(source: string) { if (source === id) return `\0${id}`; },
    async load(source: string) {
      if (source !== `\0${id}`) return;
      if (process.env.VERCEL_ENV !== "production") return "export default {}";
      const response = await fetch("https://new-store-omega.vercel.app/api/load-data", { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`Could not capture public storefront snapshot (${response.status})`);
      const data = publicSnapshot(await response.json());
      // Base64 keeps product text from becoming executable markup in the inlined bundle.
      const encoded = Buffer.from(JSON.stringify(data), "utf8").toString("base64");
      return `export default JSON.parse(new TextDecoder().decode(Uint8Array.from(atob("${encoded}"), c => c.charCodeAt(0))))`;
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  server: { allowedHosts: [".e2b.app"] },
  plugins: [storefrontSnapshot(), react(), tailwindcss(), viteSingleFile()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
