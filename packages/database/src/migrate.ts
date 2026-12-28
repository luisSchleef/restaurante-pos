import { crearDb, migrar } from "./index";

const { db, cerrar } = crearDb();
try {
  await migrar(db);
  console.log("Migraciones aplicadas.");
} finally {
  await cerrar();
}
