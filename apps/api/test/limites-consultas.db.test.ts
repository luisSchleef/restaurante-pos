import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import { mesas, pedidos, productos, usuarios } from "@mesa-pos/database";
import { crearApp } from "../src/app";
import { enviarPedido, obtenerCuenta, type Actor } from "../src/modulos/salon";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

const BASE_MS = Date.parse("2026-12-10T12:00:00.000Z");

let ana: Actor;
let mesa4Id: string;
let platoId: string;
let caroId: string;
let app: ReturnType<typeof crearApp>;

async function pedir(
  ruta: string,
  opciones: {
    metodo?: string;
    cookie?: string;
    body?: unknown;
  } = {},
) {
  const headers = new Headers({ host: "localhost" });
  if (opciones.cookie) headers.set("cookie", opciones.cookie);
  if (opciones.body !== undefined) {
    headers.set("content-type", "application/json");
  }
  const res = await app.handle(
    new Request(`http://localhost${ruta}`, {
      method: opciones.metodo ?? "GET",
      headers,
      body:
        opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
    }),
  );
  const texto = await res.text();
  return {
    status: res.status,
    cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "",
    data: texto ? JSON.parse(texto) : null,
  };
}

async function loginAdmin() {
  return pedir("/api/auth/admin", {
    metodo: "POST",
    body: { usuario: "admin", clave: "clave-test-segura" },
  });
}

async function loginAna() {
  return pedir("/api/auth/pin", {
    metodo: "POST",
    body: { pin: "2468" },
  });
}

async function limpiarYSembrar() {
  await dbPruebas.limpiar();

  const [hashAna, hashAdmin] = await Promise.all([
    Bun.password.hash("2468"),
    Bun.password.hash("clave-test-segura"),
  ]);

  const [uAna] = await db
    .insert(usuarios)
    .values([
      { nombre: "Ana", rol: "mesero", credencialHash: hashAna },
      {
        nombre: "Administración",
        rol: "administrador",
        usuario: "admin",
        credencialHash: hashAdmin,
      },
    ])
    .returning();

  ana = { id: uAna!.id, rol: "mesero" };

  const [m4] = await db.insert(mesas).values({ numero: 4 }).returning();
  mesa4Id = m4!.id;

  const [pPlato, pCaro] = await db
    .insert(productos)
    .values([
      { nombre: "Pollo con papas", precio: 6000 },
      { nombre: "Banquete", precio: LIMITES_CONTRATO.precioMax },
    ])
    .returning();
  platoId = pPlato!.id;
  caroId = pCaro!.id;

  app = crearApp({
    db,
    ahora: () => new Date(BASE_MS),
    cookieSecure: false,
  });
}

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  await limpiarYSembrar();
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("Consulta obtenerCuenta sin lectura redundante de pedidos", () => {
  test("conserva número consecutivo de rondas y consulta la tabla pedidos una sola vez", async () => {
    const r1 = await enviarPedido(db, {
      actor: ana,
      clave: "q-r1",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
    });
    await enviarPedido(db, {
      actor: ana,
      clave: "q-r2",
      mesaId: mesa4Id,
      cuentaEsperadaId: r1.cuentaId,
      versionVista: r1.version,
      lineas: [{ productoId: platoId, cantidad: 2 }],
    });

    let consultasPedidos = 0;
    const dbInstrumentada = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "transaction") {
          return (cb: (tx: unknown) => Promise<unknown>) =>
            target.transaction((tx) => {
              const txProxy = new Proxy(tx, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp === "select") {
                    return (...args: unknown[]) => {
                      const builder = (
                        txTarget.select as (...a: unknown[]) => {
                          from: (tabla: unknown) => unknown;
                        }
                      )(...args);
                      const fromOriginal = builder.from.bind(builder);
                      builder.from = (tabla: unknown) => {
                        if (tabla === pedidos) consultasPedidos++;
                        return fromOriginal(tabla);
                      };
                      return builder;
                    };
                  }
                  return Reflect.get(txTarget, txProp, txReceiver);
                },
              });
              return cb(txProxy);
            });
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const detalle = await obtenerCuenta(dbInstrumentada, r1.cuentaId);
    expect(detalle).not.toBeNull();
    expect(detalle!.pedidos.map((p) => p.numero)).toEqual([1, 2]);
    expect(consultasPedidos).toBe(1);
  });
});

describe("Topes numéricos y de texto en HTTP y PostgreSQL", () => {
  test("rechaza acumulación entre rondas sobre importeMax, permite cobrar cerca del tope int4 y valida PATCH, pagos y anulación", async () => {
    const adminLogin = await loginAdmin();
    const anaLogin = await loginAna();
    expect(adminLogin.status).toBe(200);
    expect(anaLogin.status).toBe(200);

    const patchNombreLargo = await pedir(`/api/admin/productos/${platoId}`, {
      metodo: "PATCH",
      cookie: adminLogin.cookie,
      body: { nombre: "N".repeat(LIMITES_CONTRATO.nombreProductoMax + 1) },
    });
    expect(patchNombreLargo.status).toBe(400);

    const patchPrecioAlto = await pedir(`/api/admin/productos/${platoId}`, {
      metodo: "PATCH",
      cookie: adminLogin.cookie,
      body: { precio: LIMITES_CONTRATO.precioMax + 1 },
    });
    expect(patchPrecioAlto.status).toBe(400);

    const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: anaLogin.cookie,
      body: {
        clave: "acum-r1",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: caroId, cantidad: 15 }],
      },
    });
    expect(r1.status).toBe(201);
    const cuentaId = r1.data.cuentaId as string;

    const r2Overflow = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: anaLogin.cookie,
      body: {
        clave: "acum-r2-overflow",
        cuentaId,
        version: r1.data.version,
        lineas: [{ productoId: caroId, cantidad: 6 }],
      },
    });
    expect(r2Overflow.status).toBe(400);
    expect(r2Overflow.data.codigo).toBe("DATOS_INVALIDOS");

    const r2Valida = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: anaLogin.cookie,
      body: {
        clave: "acum-r2-ok",
        cuentaId,
        version: r1.data.version,
        lineas: [{ productoId: caroId, cantidad: 5 }],
      },
    });
    expect(r2Valida.status).toBe(201);
    expect(r2Valida.data.resumen.total).toBe(20 * LIMITES_CONTRATO.precioMax);

    const detalle = await obtenerCuenta(db, cuentaId);
    const lineaId = detalle!.pedidos[0]!.lineas[0]!.lineaId;
    const anularCantAlta = await pedir(
      `/api/pedidos/${r1.data.pedidoId}/anular`,
      {
        metodo: "POST",
        cookie: anaLogin.cookie,
        body: {
          clave: "anular-cant-alta",
          version: r2Valida.data.version,
          lineas: [{ lineaId, cantidad: LIMITES_CONTRATO.cantidadMax + 1 }],
        },
      },
    );
    expect(anularCantAlta.status).toBe(400);

    const ent1 = await pedir(`/api/pedidos/${r1.data.pedidoId}/entregar`, {
      metodo: "POST",
      cookie: anaLogin.cookie,
      body: { clave: "acum-ent-1", version: r2Valida.data.version },
    });
    expect(ent1.status).toBe(200);

    const ent2 = await pedir(
      `/api/pedidos/${r2Valida.data.pedidoId}/entregar`,
      {
        metodo: "POST",
        cookie: anaLogin.cookie,
        body: { clave: "acum-ent-2", version: ent1.data.version },
      },
    );
    expect(ent2.status).toBe(200);

    const pagoAlto = await pedir(`/api/cuentas/${cuentaId}/pagos`, {
      metodo: "POST",
      cookie: adminLogin.cookie,
      body: {
        clave: "pago-sobre-tope",
        version: ent2.data.version,
        medio: "transferencia",
        importe: LIMITES_CONTRATO.importeMax + 1,
      },
    });
    expect(pagoAlto.status).toBe(400);

    const cobroOk = await pedir(`/api/cuentas/${cuentaId}/pagos`, {
      metodo: "POST",
      cookie: adminLogin.cookie,
      body: {
        clave: "pago-valido-alto",
        version: ent2.data.version,
        medio: "transferencia",
        importe: 20 * LIMITES_CONTRATO.precioMax,
      },
    });
    expect(cobroOk.status).toBe(201);
    expect(cobroOk.data.importe).toBe(20 * LIMITES_CONTRATO.precioMax);
  });
});
