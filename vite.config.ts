import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { publicSnapshot } from "./src/lib/storefrontSnapshot.mjs";
import { externalizeSnapshotImages } from "./scripts/snapshot-assets.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Capture the existing public shop at production build time. No cookies or owner
// data are requested, and a failed capture must not silently deploy a stale default.
function storefrontSnapshot(): Plugin {
  const id = "virtual:storefront-snapshot";
  return {
    name: "storefront-snapshot",
    resolveId(source: string) { if (source === id) return `\0${id}`; },
    async load(source: string) {
      if (source !== `\0${id}`) return;
      const snapshotUrl = process.env.STOREFRONT_SNAPSHOT_URL;
      if (!snapshotUrl) {
        if (process.env.VERCEL_ENV === "production") throw new Error("STOREFRONT_SNAPSHOT_URL must be configured for production builds");
        return "export default {}";
      }
      let url: URL;
      try { url = new URL(snapshotUrl); } catch { throw new Error("Invalid STOREFRONT_SNAPSHOT_URL"); }
      if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new Error("STOREFRONT_SNAPSHOT_URL must be a public HTTPS URL without credentials");
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`Could not capture public storefront snapshot (${response.status})`);
      const data = publicSnapshot(await response.json());
      const snapshot = externalizeSnapshotImages(data, (fileName, source) => this.emitFile({ type: "asset", fileName, source }));
      // Base64 keeps product text from becoming executable JavaScript in the snapshot module.
      const encoded = Buffer.from(JSON.stringify(snapshot), "utf8").toString("base64");
      return `export default JSON.parse(new TextDecoder().decode(Uint8Array.from(atob("${encoded}"), c => c.charCodeAt(0))))`;
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  server: { allowedHosts: [".e2b.app"] },
  plugins: [storefrontSnapshot(), react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
