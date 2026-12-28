import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { crearServidorEstatico } from "../src/http/estaticos";

describe("http/estaticos: entrega asíncrona, compresión, seguridad y PWA", () => {
  let raizTemp = "";
  let distDir = "";

  beforeAll(async () => {
    raizTemp = await mkdtemp(path.join(tmpdir(), "mesa-estaticos-"));
    distDir = path.join(raizTemp, "dist");
    await mkdir(path.join(distDir, "assets"), { recursive: true });
    await writeFile(path.join(raizTemp, "secreto.txt"), "NO_EXPONER");
    await writeFile(
      path.join(distDir, "index.html"),
      "<!doctype html><html><body>Mesa POS</body></html>",
    );
    await writeFile(
      path.join(distDir, "sw.js"),
      "self.addEventListener('fetch', () => {});",
    );
    await writeFile(
      path.join(distDir, "manifest.webmanifest"),
      JSON.stringify({ name: "Mesa POS" }),
    );
    await writeFile(path.join(distDir, "icon-192.png"), "PNGDATA");
    await writeFile(
      path.join(distDir, "assets", "sin-gz.js"),
      "console.log('sin precompresion');",
    );
    await writeFile(
      path.join(distDir, "assets", "pre.css"),
      "body { color: #111; }",
    );
    await writeFile(
      path.join(distDir, "assets", "pre.css.gz"),
      gzipSync(Buffer.from("body { color: #222; }")),
    );
  });

  afterAll(async () => {
    if (raizTemp) {
      await rm(raizTemp, { recursive: true, force: true });
    }
  });

  test("no usa E/S síncrona, caché gzip en memoria ni compresión al vuelo", async () => {
    const fuente = await readFile(
      path.join(import.meta.dir, "..", "src", "http", "estaticos.ts"),
      "utf8",
    );
    expect(fuente).not.toMatch(/\b(?:existsSync|statSync|readFileSync)\b/);
    expect(fuente).not.toMatch(/\bnew\s+Map\s*</);
    expect(fuente).not.toMatch(/\bCompressionStream\b/);
  });

  test("sirve archivos PWA con no-cache, íconos con caché media y fallback SPA", async () => {
    const servir = crearServidorEstatico(distDir);

    for (const ruta of ["/", "/sw.js", "/manifest.webmanifest", "/mesero"]) {
      const set: { status?: number | string } = {};
      const res = await servir(new Request(`http://localhost${ruta}`), set);
      expect(res).toBeInstanceOf(Response);
      const respuesta = res as Response;
      expect(respuesta.status).toBe(200);
      expect(respuesta.headers.get("cache-control")).toBe("no-cache");
    }

    const setIcono: { status?: number | string } = {};
    const resIcono = (await servir(
      new Request("http://localhost/icon-192.png"),
      setIcono,
    )) as Response;
    expect(resIcono.status).toBe(200);
    expect(resIcono.headers.get("cache-control")).toBe("public, max-age=3600");
  });

  test("no aplica Cache-Control immutable a rutas normalizadas fuera de /assets/", async () => {
    const servir = crearServidorEstatico(distDir);

    for (const ruta of [
      "/assets/%2e%2e/sw.js",
      "/assets/%2e%2e%2fsw.js",
      "/assets/%2e%2e/index.html",
      "/assets/%2e%2e%2findex.html",
    ]) {
      const res = (await servir(
        new Request(`http://localhost${ruta}`),
        {},
      )) as Response;
      expect(res.status).toBe(200);
      const cacheControl = res.headers.get("cache-control");
      expect(cacheControl).toBe("no-cache");
      expect(cacheControl).not.toContain("immutable");
    }
  });

  test("sirve .gz pregenerado cuando existe y sirve original sin comprimir al vuelo si falta .gz", async () => {
    const servir = crearServidorEstatico(distDir);

    const resPreGz = (await servir(
      new Request("http://localhost/assets/pre.css", {
        headers: { "accept-encoding": "gzip, br" },
      }),
      {},
    )) as Response;
    expect(resPreGz.status).toBe(200);
    expect(resPreGz.headers.get("content-encoding")).toBe("gzip");
    expect(resPreGz.headers.get("vary")).toBe("Accept-Encoding");
    expect(resPreGz.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(
      gunzipSync(Buffer.from(await resPreGz.arrayBuffer())).toString("utf8"),
    ).toBe("body { color: #222; }");

    const resSinGz = (await servir(
      new Request("http://localhost/assets/sin-gz.js", {
        headers: { "accept-encoding": "gzip, br" },
      }),
      {},
    )) as Response;
    expect(resSinGz.status).toBe(200);
    expect(resSinGz.headers.get("content-encoding")).toBeNull();
    expect(resSinGz.headers.get("vary")).toBe("Accept-Encoding");
    expect(resSinGz.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );
    expect(await resSinGz.text()).toBe("console.log('sin precompresion');");

    const resGzipRechazado = (await servir(
      new Request("http://localhost/assets/pre.css", {
        headers: { "accept-encoding": "gzip;q=0" },
      }),
      {},
    )) as Response;
    expect(resGzipRechazado.headers.get("content-encoding")).toBeNull();
    expect(resGzipRechazado.headers.get("vary")).toBe("Accept-Encoding");

    const resRange = (await servir(
      new Request("http://localhost/assets/pre.css", {
        headers: { "accept-encoding": "gzip", range: "bytes=0-9" },
      }),
      {},
    )) as Response;
    expect(resRange.headers.get("content-encoding")).toBeNull();
  });

  test("bloquea traversal, rutas malformadas, bytes nulos y rutas de API/assets inexistentes", async () => {
    const servir = crearServidorEstatico(distDir);

    for (const rutaInvalida of ["/%E0%A4%A", "/index.html%00.js"]) {
      const set: { status?: number | string } = {};
      const res = await servir(
        new Request(`http://localhost${rutaInvalida}`),
        set,
      );
      expect(set.status).toBe(400);
      expect(res).toEqual({
        error: "Ruta inválida",
        codigo: "DATOS_INVALIDOS",
      });
    }

    for (const rutaTraversal of [
      "/%2e%2e%2fsecreto.txt",
      "/%2e%2e/secreto.txt",
    ]) {
      const res = (await servir(
        new Request(`http://localhost${rutaTraversal}`),
        {},
      )) as Response;
      expect(res.status).toBe(200);
      const texto = await res.text();
      expect(texto).not.toContain("NO_EXPONER");
      expect(texto).toContain("Mesa POS");
    }

    const setTraversalAsset: { status?: number | string } = {};
    const resTraversalAsset = (await servir(
      new Request("http://localhost/assets/%2e%2e%2f%2e%2e%2fsecreto.txt"),
      setTraversalAsset,
    )) as Response;
    expect(setTraversalAsset.status).toBe(404);
    expect(resTraversalAsset.status).toBe(404);

    for (const rutaApi of ["/api", "/api/mesas", "/ws"]) {
      const set: { status?: number | string } = {};
      const res = await servir(new Request(`http://localhost${rutaApi}`), set);
      expect(set.status).toBe(404);
      expect(res).toEqual({
        error: "Ruta no encontrada",
        codigo: "NO_ENCONTRADO",
      });
    }

    const setAsset: { status?: number | string } = {};
    const resAsset = (await servir(
      new Request("http://localhost/assets/inexistente.js"),
      setAsset,
    )) as Response;
    expect(setAsset.status).toBe(404);
    expect(resAsset.status).toBe(404);
  });
});
