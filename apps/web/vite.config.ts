import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { constants, gzipSync } from "node:zlib";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";

const REPO_ROOT = path.resolve(import.meta.dirname, "../..");
const SRC_DIR = path.resolve(import.meta.dirname, "src");
const PUERTO_WEB_DEFECTO = 5173;
const PUERTO_API_DEFECTO = 3001;

function leerPuerto(
  env: Record<string, string>,
  clave: "WEB_PORT" | "API_PORT",
  porDefecto: number,
): number {
  const crudo = env[clave]?.trim();
  if (!crudo) return porDefecto;
  if (!/^\d+$/.test(crudo)) {
    throw new Error(`${clave} debe ser un puerto TCP válido (1-65535)`);
  }
  const puerto = Number(crudo);
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new Error(`${clave} debe ser un puerto TCP válido (1-65535)`);
  }
  return puerto;
}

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

export default defineConfig(({ command, mode }) => {
  const base = {
    plugins: [react(), precomprimirAssetsGzip()],
    resolve: {
      alias: {
        "@": SRC_DIR,
      },
    },
  };

  if (command !== "serve") {
    return base;
  }

  const env = loadEnv(mode, REPO_ROOT, ["WEB_PORT", "API_PORT"]);
  const webPort = leerPuerto(env, "WEB_PORT", PUERTO_WEB_DEFECTO);
  const apiPort = leerPuerto(env, "API_PORT", PUERTO_API_DEFECTO);

  return {
    ...base,
    server: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
      proxy: {
        "/api": {
          target: `http://127.0.0.1:${apiPort}`,
          changeOrigin: false,
        },
        "/ws": {
          target: `ws://127.0.0.1:${apiPort}`,
          ws: true,
          changeOrigin: false,
        },
      },
    },
  };
});
