import { stat } from "node:fs/promises";
import path from "node:path";
import type { RespuestaErrorApi } from "@mesa-pos/contracts";

const ARCHIVOS_SIN_CACHE = new Set([
  "index.html",
  "sw.js",
  "manifest.webmanifest",
]);

function admiteGzip(request: Request): boolean {
  const valores =
    request.headers.get("accept-encoding")?.toLowerCase().split(",") ?? [];
  let todos = false;
  for (const valor of valores) {
    const [nombre, peso] = valor.trim().split(/\s*;\s*/);
    const acepta =
      peso === undefined || Number(peso.replace(/^q\s*=\s*/, "")) > 0;
    if (nombre === "gzip") return acepta;
    if (nombre === "*") todos = acepta;
  }
  return todos;
}

async function esArchivoRegular(ruta: string): Promise<boolean> {
  try {
    return (await stat(ruta)).isFile();
  } catch {
    return false;
  }
}

export function crearServidorEstatico(distRoot: string) {
  const raizResuelta = distRoot ? path.resolve(distRoot) : "";
  const dirAssets = raizResuelta ? path.join(raizResuelta, "assets") : "";

  return async function servirEstatico(
    request: Request,
    set: { status?: number | string },
  ): Promise<Response | RespuestaErrorApi> {
    if (!raizResuelta) {
      set.status = 404;
      return { error: "Ruta no encontrada", codigo: "NO_ENCONTRADO" };
    }

    const url = new URL(request.url);
    if (
      url.pathname === "/api" ||
      url.pathname.startsWith("/api/") ||
      url.pathname === "/ws"
    ) {
      set.status = 404;
      return { error: "Ruta no encontrada", codigo: "NO_ENCONTRADO" };
    }

    let rutaRelativa: string;
    try {
      rutaRelativa = decodeURIComponent(url.pathname).replace(/^\/+/, "");
    } catch {
      set.status = 400;
      return { error: "Ruta inválida", codigo: "DATOS_INVALIDOS" };
    }

    if (rutaRelativa.includes("\0")) {
      set.status = 400;
      return { error: "Ruta inválida", codigo: "DATOS_INVALIDOS" };
    }

    const objetivo = path.resolve(raizResuelta, rutaRelativa || "index.html");
    const dentroDeDist =
      objetivo === raizResuelta ||
      objetivo.startsWith(`${raizResuelta}${path.sep}`);
    const esAsset = objetivo.startsWith(`${dirAssets}${path.sep}`);

    if (dentroDeDist && (await esArchivoRegular(objetivo))) {
      const cacheControl = esAsset
        ? "public, max-age=31536000, immutable"
        : ARCHIVOS_SIN_CACHE.has(path.basename(objetivo))
          ? "no-cache"
          : "public, max-age=3600";
      const archivo = Bun.file(objetivo);
      const headers = new Headers({ "cache-control": cacheControl });
      if (esAsset && /\.(js|css)$/.test(objetivo)) {
        headers.set("vary", "Accept-Encoding");
        if (!request.headers.has("range") && admiteGzip(request)) {
          const archivoGz = `${objetivo}.gz`;
          if (await esArchivoRegular(archivoGz)) {
            headers.set("content-type", archivo.type);
            headers.set("content-encoding", "gzip");
            return new Response(Bun.file(archivoGz), { headers });
          }
        }
      }
      return new Response(archivo, { headers });
    }

    if (esAsset || url.pathname.startsWith("/assets/")) {
      set.status = 404;
      return new Response("Not found", { status: 404 });
    }

    const indexHtml = path.join(raizResuelta, "index.html");
    if (await esArchivoRegular(indexHtml)) {
      return new Response(Bun.file(indexHtml), {
        headers: { "cache-control": "no-cache" },
      });
    }

    set.status = 404;
    return { error: "Ruta no encontrada", codigo: "NO_ENCONTRADO" };
  };
}
