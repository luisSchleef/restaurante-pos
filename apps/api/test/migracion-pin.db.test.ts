import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { eq } from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  intentosAcceso,
  PIN_PEPPER_DEV,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { crearApp } from "../src/app";
import { autenticarPin, pinEnUso } from "../src/modulos/auth";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

const BASE_MS = Date.parse("2026-12-20T12:00:00.000Z");

type Barrera = {
  esperar: Promise<void>;
  liberar: () => void;
};

function crearBarrera(): Barrera {
  let liberar!: () => void;
  const esperar = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  return { esperar, liberar };
}

/**
 * Envuelve `db` para pausar deterministamente la segunda consulta SELECT sobre `usuarios`
 * (consulta de candidatos pendientes) justo después de que falló la búsqueda indexada.
 */
function crearDbConPausaEnSegundaConsultaUsuarios(
  base: Database,
  alAlcanzarPausa: () => void,
  continuar: Promise<void>,
): {
  dbEnvuelta: Database;
  obtenerConsultasUsuarios: () => number;
  obtenerUpdatesUsuarios: () => number;
} {
  let consultasUsuarios = 0;
  let updatesUsuarios = 0;
  let pausaActivada = false;

  function envolverThenable<T extends object>(obj: T): T {
    return new Proxy(obj, {
      get(target, prop, receiver) {
        if (prop === "then") {
          const thenOriginal = Reflect.get(target, prop, target);
          if (typeof thenOriginal !== "function") return thenOriginal;
          return (
            onFulfilled?: (value: unknown) => unknown,
            onRejected?: (reason: unknown) => unknown,
          ) => {
            if (!pausaActivada) {
              pausaActivada = true;
              alAlcanzarPausa();
              return continuar
                .then(
                  () =>
                    new Promise((resolve, reject) => {
                      thenOriginal.call(target, resolve, reject);
                    }),
                )
                .then(onFulfilled, onRejected);
            }
            return thenOriginal.call(target, onFulfilled, onRejected);
          };
        }
        const valor = Reflect.get(target, prop, target);
        if (typeof valor === "function") {
          return (...args: unknown[]) => {
            const res = valor.apply(target, args);
            if (res === target) return receiver;
            if (res && typeof res === "object") return envolverThenable(res);
            return res;
          };
        }
        return valor;
      },
    });
  }

  const dbEnvuelta = new Proxy(base, {
    get(target, prop) {
      if (prop === "select") {
        return (...args: Parameters<Database["select"]>) => {
          const builder = target.select(...args);
          const fromOriginal = builder.from.bind(builder);
          builder.from = ((tabla: unknown) => {
            const res = fromOriginal(
              tabla as Parameters<typeof fromOriginal>[0],
            );
            if (tabla === usuarios) {
              consultasUsuarios++;
              if (consultasUsuarios === 2) {
                return envolverThenable(res);
              }
            }
            return res;
          }) as typeof builder.from;
          return builder;
        };
      }
      if (prop === "update") {
        return (...args: Parameters<Database["update"]>) => {
          if (args[0] === usuarios) updatesUsuarios++;
          return target.update(...args);
        };
      }
      const valor = Reflect.get(target, prop, target);
      return typeof valor === "function" ? valor.bind(target) : valor;
    },
  });

  return {
    dbEnvuelta,
    obtenerConsultasUsuarios: () => consultasUsuarios,
    obtenerUpdatesUsuarios: () => updatesUsuarios,
  };
}

function contarOperacionesUsuarios(base: Database) {
  let selects = 0;
  let updates = 0;

  const dbContada = new Proxy(base, {
    get(target, prop) {
      if (prop === "select") {
        return (...args: Parameters<Database["select"]>) => {
          const builder = target.select(...args);
          const fromOriginal = builder.from.bind(builder);
          builder.from = ((tabla: unknown) => {
            if (tabla === usuarios) selects++;
            return fromOriginal(tabla as Parameters<typeof fromOriginal>[0]);
          }) as typeof builder.from;
          return builder;
        };
      }
      if (prop === "update") {
        return (...args: Parameters<Database["update"]>) => {
          if (args[0] === usuarios) updates++;
          return target.update(...args);
        };
      }
      const valor = Reflect.get(target, prop, target);
      return typeof valor === "function" ? valor.bind(target) : valor;
    },
  });

  return {
    dbContada,
    contadores: () => ({ selects, updates }),
  };
}

async function postPin(
  app: ReturnType<typeof crearApp>,
  pin: string,
  ip: string,
) {
  const res = await app.handle(
    new Request("http://localhost/api/auth/pin", {
      method: "POST",
      headers: {
        host: "localhost",
        "content-type": "application/json",
        "x-forwarded-for": ip,
      },
      body: JSON.stringify({ pin }),
    }),
  );
  const texto = await res.text();
  return {
    status: res.status,
    cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "",
    data: texto ? JSON.parse(texto) : null,
  };
}

let anaId: string;
let anaCredencialHash: string;

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  await dbPruebas.limpiar();
  anaCredencialHash = await Bun.password.hash("1111");
  const [ana] = await db
    .insert(usuarios)
    .values({
      nombre: "Ana",
      rol: "mesero",
      credencialHash: anaCredencialHash,
      pinIndice: null,
    })
    .returning();
  anaId = ana!.id;
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("Migración y rotación concurrente de PIN sin 401 transitorio", () => {
  test("dos ingresos válidos intercalados durante migración inicial completan con 200 sin registrar fallos", async () => {
    const hashOtro = await Bun.password.hash("2222");
    await db.insert(usuarios).values({
      nombre: "Luis",
      rol: "mesero",
      credencialHash: hashOtro,
      pinIndice: null,
    });

    const primeraEnPausa = crearBarrera();
    const liberarPrimera = crearBarrera();
    const { dbEnvuelta, obtenerConsultasUsuarios, obtenerUpdatesUsuarios } =
      crearDbConPausaEnSegundaConsultaUsuarios(
        db,
        primeraEnPausa.liberar,
        liberarPrimera.esperar,
      );

    const app1 = crearApp({
      db: dbEnvuelta,
      ahora: () => new Date(BASE_MS),
      cookieSecure: false,
      confiarEnProxy: true,
      pinPepper: PIN_PEPPER_DEV,
    });
    const app2 = crearApp({
      db,
      ahora: () => new Date(BASE_MS),
      cookieSecure: false,
      confiarEnProxy: true,
      pinPepper: PIN_PEPPER_DEV,
    });

    const promesaIngreso1 = postPin(app1, "1111", "10.1.0.1");
    await primeraEnPausa.esperar;
    expect(obtenerConsultasUsuarios()).toBe(2);

    // El segundo ingreso completa la migración mientras el primero espera antes de consultar pendientes.
    const ingreso2 = await postPin(app2, "1111", "10.1.0.2");
    expect(ingreso2.status).toBe(200);
    expect(ingreso2.data).toEqual({
      usuario: {
        id: anaId,
        nombre: "Ana",
        rol: "mesero",
      },
    });

    const [anaMigrada] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.id, anaId));
    expect(anaMigrada?.pinIndice).toBe(
      calcularIndicePin("1111", PIN_PEPPER_DEV),
    );

    liberarPrimera.liberar();
    const ingreso1 = await promesaIngreso1;
    expect(ingreso1.status).toBe(200);
    expect(ingreso1.data).toEqual({
      usuario: {
        id: anaId,
        nombre: "Ana",
        rol: "mesero",
      },
    });
    expect(ingreso1.cookie).toContain("mesa_pos_sesion=");
    expect(obtenerUpdatesUsuarios()).toBe(0);

    const resYo = await app2.handle(
      new Request("http://localhost/api/auth/yo", {
        headers: { host: "localhost", cookie: ingreso1.cookie },
      }),
    );
    expect(resYo.status).toBe(200);
    expect(await resYo.json()).toEqual({
      usuario: { id: anaId, nombre: "Ana", rol: "mesero" },
    });

    const fallos = await db.select().from(intentosAcceso);
    expect(fallos).toHaveLength(0);
  });

  test("dos ingresos válidos intercalados durante rotación de PIN_PEPPER completan con 200", async () => {
    const claveAnterior = "pepper-anterior-produccion-0123456789";
    const claveNueva = "pepper-nuevo-produccion-abcdef0123456789";

    await db
      .update(usuarios)
      .set({ pinIndice: calcularIndicePin("1111", claveAnterior) })
      .where(eq(usuarios.id, anaId));

    const primeraEnPausa = crearBarrera();
    const liberarPrimera = crearBarrera();
    const { dbEnvuelta } = crearDbConPausaEnSegundaConsultaUsuarios(
      db,
      primeraEnPausa.liberar,
      liberarPrimera.esperar,
    );

    const app1 = crearApp({
      db: dbEnvuelta,
      ahora: () => new Date(BASE_MS),
      cookieSecure: false,
      confiarEnProxy: true,
      pinPepper: claveNueva,
    });
    const app2 = crearApp({
      db,
      ahora: () => new Date(BASE_MS),
      cookieSecure: false,
      confiarEnProxy: true,
      pinPepper: claveNueva,
    });

    const promesaIngreso1 = postPin(app1, "1111", "10.2.0.1");
    await primeraEnPausa.esperar;

    const ingreso2 = await postPin(app2, "1111", "10.2.0.2");
    expect(ingreso2.status).toBe(200);

    const [anaRotada] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.id, anaId));
    expect(anaRotada?.pinIndice).toBe(calcularIndicePin("1111", claveNueva));

    liberarPrimera.liberar();
    const ingreso1 = await promesaIngreso1;
    expect(ingreso1.status).toBe(200);
    expect(ingreso1.data).toEqual({
      usuario: {
        id: anaId,
        nombre: "Ana",
        rol: "mesero",
      },
    });

    const fallos = await db.select().from(intentosAcceso);
    expect(fallos).toHaveLength(0);
  });

  test("conserva ruta rápida indexada y verificación Argon2id tras migración e intercalado", async () => {
    // 1. Primera autenticación migra el índice; la siguiente usa solo la ruta rápida indexada.
    const migrado = await autenticarPin(db, "1111", PIN_PEPPER_DEV);
    expect(migrado).toEqual({
      usuario: { id: anaId, nombre: "Ana", rol: "mesero" },
      credencialHash: anaCredencialHash,
    });

    const { dbContada, contadores } = contarOperacionesUsuarios(db);
    const rapido = await autenticarPin(dbContada, "1111", PIN_PEPPER_DEV);
    expect(rapido).toEqual({
      usuario: { id: anaId, nombre: "Ana", rol: "mesero" },
      credencialHash: anaCredencialHash,
    });
    expect(contadores()).toEqual({ selects: 1, updates: 0 });

    // 2. Si durante un intercalado aparece un pin_indice coincidente cuyo hash Argon2 no corresponde, rechaza.
    await db
      .update(usuarios)
      .set({ pinIndice: null })
      .where(eq(usuarios.id, anaId));

    const primeraEnPausa = crearBarrera();
    const liberarPrimera = crearBarrera();
    const { dbEnvuelta } = crearDbConPausaEnSegundaConsultaUsuarios(
      db,
      primeraEnPausa.liberar,
      liberarPrimera.esperar,
    );

    const promesaAuth = autenticarPin(dbEnvuelta, "1111", PIN_PEPPER_DEV);
    await primeraEnPausa.esperar;

    const hashDistinto = await Bun.password.hash("9999");
    await db
      .update(usuarios)
      .set({
        credencialHash: hashDistinto,
        pinIndice: calcularIndicePin("1111", PIN_PEPPER_DEV),
      })
      .where(eq(usuarios.id, anaId));

    liberarPrimera.liberar();
    expect(await promesaAuth).toBeNull();
  });

  test("pinEnUso detecta el PIN aunque un ingreso concurrente complete la migración entre consultas", async () => {
    const primeraEnPausa = crearBarrera();
    const liberarPrimera = crearBarrera();
    const { dbEnvuelta } = crearDbConPausaEnSegundaConsultaUsuarios(
      db,
      primeraEnPausa.liberar,
      liberarPrimera.esperar,
    );

    const promesaEnUso = pinEnUso(
      dbEnvuelta,
      "1111",
      undefined,
      PIN_PEPPER_DEV,
    );
    await primeraEnPausa.esperar;

    const ingreso = await autenticarPin(db, "1111", PIN_PEPPER_DEV);
    expect(ingreso?.usuario.id).toBe(anaId);
    expect(ingreso?.credencialHash).toBe(anaCredencialHash);

    liberarPrimera.liberar();
    expect(await promesaEnUso).toBe(true);
  });
});
