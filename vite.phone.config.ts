import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

/** Version téléphone : mêmes écrans, mais tout tourne dans l'app (npm run phone:build → dist-phone/) */
const here = path.dirname(fileURLToPath(import.meta.url));
const src = (p: string) => path.join(here, "src", p);

/** Dans le navigateur de développement seulement : remplace l'accès réseau du téléphone */
const net = (): Plugin => ({
  name: "reseau-du-telephone",
  configureServer(server) {
    server.middlewares.use("/__net", async (req, res) => {
      const url = new URL(new URL(req.url!, "http://x").searchParams.get("url") ?? "");
      if (url.protocol !== "https:" || !/(^|\.)(lego\.com|rebrickable\.com)$/.test(url.hostname)) {
        res.statusCode = 403;
        return res.end();
      }
      const r = await fetch(url, { method: req.method, headers: { "User-Agent": "Mozilla/5.0 BrickVault" } });
      res.statusCode = r.status;
      res.setHeader("Content-Type", r.headers.get("content-type") ?? "");
      res.end(Buffer.from(await r.arrayBuffer()));
    });
  },
});

export default defineConfig({
  root: src("phone"),
  publicDir: path.join(here, "mobile", "public"),
  base: "./",
  plugins: [react(), net()],
  define: { "process.env": {} },
  resolve: {
    alias: [
      { find: "next/server", replacement: src("phone/next-server.ts") },
      { find: "@/lib/dump-rows", replacement: src("phone/dump-rows.ts") },
      { find: "@/lib/store-file", replacement: src("phone/store-file.ts") },
      { find: "@/lib/part-images", replacement: src("phone/part-images.ts") },
      { find: "@/lib/images", replacement: src("phone/images.ts") },
      { find: "@/lib/ai-key", replacement: src("phone/ai-key.ts") },
      { find: /^@\/lib\/manual$/, replacement: src("phone/manual.ts") },
      { find: "@/components/QrShareButton", replacement: src("phone/PhoneMenu.tsx") },
      { find: "@", replacement: path.join(here, "src") },
    ],
  },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["mupdf"] },
  build: { outDir: path.join(here, "dist-phone"), emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
  server: { port: 5190, fs: { allow: [here] } },
});
