import { leerConfigServicio } from "./config";
import { ejecutarServicioImpresion } from "./worker";

let config: ReturnType<typeof leerConfigServicio>;
try {
  config = leerConfigServicio(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const controlador = new AbortController();
for (const senal of ["SIGINT", "SIGTERM"] as const) {
  process.on(senal, () => {
    controlador.abort();
  });
}

console.log(
  `Servicio de impresión iniciado -> API: ${config.apiUrl} | Política: ${config.politicaDestino}`,
);

await ejecutarServicioImpresion({
  apiUrl: config.apiUrl,
  token: config.token,
  politicaDestino: config.politicaDestino,
  zonaHoraria: config.zonaHoraria,
  intervaloMs: config.intervaloMs,
  signal: controlador.signal,
});
