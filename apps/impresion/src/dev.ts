import { leerConfigServicio } from "./config";

const { apiUrl } = leerConfigServicio(process.env);
const limite = Date.now() + 30_000;

while (true) {
  const respuesta = await fetch(`${apiUrl}/api/salud`, {
    signal: AbortSignal.timeout(1000),
  }).catch(() => null);
  if (respuesta?.ok) break;
  if (Date.now() >= limite) {
    throw new Error(
      "La API no respondió en 30 segundos. Revisa API_URL y dev:api.",
    );
  }
  await Bun.sleep(250);
}

await import("./index");
