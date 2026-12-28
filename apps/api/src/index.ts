import { crearDb } from "@mesa-pos/database";
import { crearApp } from "./app";
import { iniciarMantenimientoPeriodico } from "./compartido/mantenimiento";
import { validarEntornoProduccion } from "./config";

try {
  validarEntornoProduccion(process.env);
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const puerto = Number(process.env.PORT?.trim() || 3001);
const host = process.env.HOST ?? "0.0.0.0";
const { db, cerrar } = crearDb();
const app = crearApp({ db });
const mantenimiento = iniciarMantenimientoPeriodico(db);

app.listen({ port: puerto, hostname: host });
console.log(`API Mesa POS escuchando en http://${host}:${puerto}`);

for (const senal of ["SIGINT", "SIGTERM"] as const) {
  process.on(senal, async () => {
    mantenimiento.detener();
    await app.stop();
    await cerrar();
    process.exit(0);
  });
}
