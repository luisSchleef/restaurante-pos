import {
  CREDENCIALES_DEV,
  rechazarCredencialDesarrollo,
} from "@mesa-pos/contracts/credenciales";
import { eq } from "drizzle-orm";
import {
  calcularIndicePin,
  configuracion,
  configuracionImpresion,
  crearDb,
  mesas,
  PIN_PEPPER_DEV,
  productos,
  usuarios,
  validarPinPepperProduccion,
  type Database,
} from "./index";

const MESAS_INICIALES = Array.from({ length: 10 }, (_, i) => ({
  numero: i + 1,
}));

const PRODUCTOS_INICIALES = [
  { nombre: "Pollo con papas", precio: 6000 },
  { nombre: "Lomo saltado", precio: 8500 },
  { nombre: "Empanada de pino", precio: 2500 },
  { nombre: "Ensalada chilena", precio: 3500 },
  { nombre: "Bebida 350 ml", precio: 1500 },
  { nombre: "Bebida 1,5 L", precio: 3000 },
  { nombre: "Jugo natural", precio: 2500 },
  { nombre: "Café espresso", precio: 2000 },
];

export type OpcionesSeed = {
  env?: NodeJS.ProcessEnv;
};

export async function sembrar(db: Database, opciones: OpcionesSeed = {}) {
  const env = opciones.env ?? process.env;
  const esProduccion = env.NODE_ENV === "production";
  const nombreRestaurante =
    env.SEED_NOMBRE_RESTAURANTE?.trim() || "Restaurante";

  await db.transaction(async (tx) => {
    const adminExistente = await tx
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(eq(usuarios.rol, "administrador"))
      .limit(1);

    const meserosExistentes = await tx
      .select({ id: usuarios.id })
      .from(usuarios)
      .where(eq(usuarios.rol, "mesero"))
      .limit(1);

    let adminNuevo: { usuario: string; nombre: string; clave: string } | null =
      null;
    if (adminExistente.length === 0) {
      const adminUsuario = env.SEED_ADMIN_USER?.trim() || "admin";
      const adminNombre = env.SEED_ADMIN_NOMBRE?.trim() || "Administración";
      const adminClave = env.SEED_ADMIN_PASSWORD?.trim() || "";

      if (esProduccion && !adminClave) {
        throw new Error(
          "Define SEED_ADMIN_PASSWORD en .env para crear el administrador inicial en producción",
        );
      }
      if (esProduccion) {
        rechazarCredencialDesarrollo("SEED_ADMIN_PASSWORD", adminClave);
      }
      adminNuevo = {
        usuario: adminUsuario,
        nombre: adminNombre,
        clave: adminClave || CREDENCIALES_DEV.SEED_ADMIN_PASSWORD,
      };
    }

    let meseroNuevo: { nombre: string; pin: string } | null = null;
    if (meserosExistentes.length === 0) {
      const meseroNombre = env.SEED_MESERO_NOMBRE?.trim() || "Mesero 1";
      const meseroPinEnv = env.SEED_MESERO_PIN?.trim() || "";
      if (esProduccion && !meseroPinEnv) {
        throw new Error(
          "Define SEED_MESERO_PIN en .env para crear el mesero inicial en producción",
        );
      }
      const meseroPin = esProduccion
        ? meseroPinEnv
        : meseroPinEnv || CREDENCIALES_DEV.SEED_MESERO_PIN;
      if (!/^\d{4}$/.test(meseroPin)) {
        throw new Error("SEED_MESERO_PIN debe tener exactamente 4 dígitos");
      }
      if (esProduccion) {
        rechazarCredencialDesarrollo("SEED_MESERO_PIN", meseroPin);
      }
      meseroNuevo = { nombre: meseroNombre, pin: meseroPin };
    }

    let pinPepper: string | null = null;
    if (meseroNuevo) {
      pinPepper = esProduccion
        ? validarPinPepperProduccion(env.PIN_PEPPER)
        : env.PIN_PEPPER?.trim() || PIN_PEPPER_DEV;
    }

    const [primeraConfiguracion] = await tx
      .insert(configuracion)
      .values({ id: 1, nombreRestaurante })
      .onConflictDoNothing({ target: configuracion.id })
      .returning({ id: configuracion.id });

    if (adminNuevo) {
      const adminHash = await Bun.password.hash(adminNuevo.clave);
      await tx
        .insert(usuarios)
        .values({
          nombre: adminNuevo.nombre,
          rol: "administrador",
          usuario: adminNuevo.usuario,
          credencialHash: adminHash,
        })
        .onConflictDoNothing({ target: usuarios.usuario });
    }

    if (meseroNuevo && pinPepper) {
      const meseroHash = await Bun.password.hash(meseroNuevo.pin);
      const pinIndice = calcularIndicePin(meseroNuevo.pin, pinPepper);
      await tx.insert(usuarios).values({
        nombre: meseroNuevo.nombre,
        rol: "mesero",
        credencialHash: meseroHash,
        pinIndice,
      });
    }

    if (esProduccion) return;

    if (primeraConfiguracion) {
      const mesasExistentes = await tx
        .select({ id: mesas.id })
        .from(mesas)
        .limit(1);

      if (mesasExistentes.length === 0) {
        await tx
          .insert(mesas)
          .values(MESAS_INICIALES)
          .onConflictDoNothing({ target: mesas.numero });
      }

      const productosExistentes = await tx
        .select({ id: productos.id })
        .from(productos)
        .limit(1);

      if (productosExistentes.length === 0) {
        await tx.insert(productos).values(PRODUCTOS_INICIALES);
      }
    }

    const seedImpresoraHost = env.SEED_IMPRESORA_HOST?.trim() || "";
    if (seedImpresoraHost) {
      if (seedImpresoraHost !== "127.0.0.1") {
        throw new Error(
          "SEED_IMPRESORA_HOST solo admite 127.0.0.1 para el simulador local",
        );
      }
      const puertoRaw = env.SEED_IMPRESORA_PUERTO?.trim() || "9100";
      const puerto = Number(puertoRaw);
      if (
        !/^\d+$/.test(puertoRaw) ||
        !Number.isInteger(puerto) ||
        puerto < 1 ||
        puerto > 65535
      ) {
        throw new Error(
          "SEED_IMPRESORA_PUERTO debe ser un puerto TCP entre 1 y 65535",
        );
      }
      const papelRaw = env.SEED_IMPRESORA_PAPEL?.trim() || "80";
      const papel = Number(papelRaw);
      if (papel !== 58 && papel !== 80) {
        throw new Error("SEED_IMPRESORA_PAPEL debe ser 58 u 80");
      }
      await tx
        .insert(configuracionImpresion)
        .values({
          id: 1,
          nombre: "Cocina",
          host: seedImpresoraHost,
          puerto,
          papel,
          activa: true,
        })
        .onConflictDoUpdate({
          target: configuracionImpresion.id,
          set: { puerto, papel },
          setWhere: eq(configuracionImpresion.host, seedImpresoraHost),
        });
    }
  });
}

if (import.meta.main) {
  const { db, cerrar } = crearDb();
  try {
    await sembrar(db);
    console.log("Datos iniciales listos.");
  } finally {
    await cerrar();
  }
}
