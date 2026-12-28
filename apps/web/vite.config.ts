import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { constants, gzipSync } from "node:zlib";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

const repoRoot = path.resolve(import.meta.dirname, "../..");

function precomprimirAssetsGzip(): Plugin {
  let assetsDir = "";

  return {
    name: "precomprimir-assets-gzip",
    apply: "build",
    configResolved(config) {
      assetsDir = path.resolve(config.root, config.build.outDir, "assets");
    },
    async closeBundle() {
      let entradas: string[];
      try {
        entradas = await readdir(assetsDir);
      } catch {
        return;
      }

      const objetivos = entradas.filter((nombre) => /\.(js|css)$/.test(nombre));
      await Promise.all(
        objetivos.map(async (nombre) => {
          const ruta = path.join(assetsDir, nombre);
          const contenido = await readFile(ruta);
          const comprimido = gzipSync(contenido, {
            level: constants.Z_BEST_COMPRESSION,
          });
          await writeFile(`${ruta}.gz`, comprimido);
        }),
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, repoRoot, ""), ...process.env };
  const apiPort = env.PORT?.trim() || "3001";
  const apiTarget =
    env.VITE_API_TARGET?.trim() || `http://127.0.0.1:${apiPort}`;
  const vitePort = Number(env.VITE_PORT?.trim() || 5173);

  return {
    plugins: [react(), precomprimirAssetsGzip()],
    server: {
      host: "127.0.0.1",
      port: vitePort,
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: false,
        },
        "/ws": {
          target: apiTarget.replace(/^http/, "ws"),
          ws: true,
          changeOrigin: false,
        },
      },
    },
  };
});
