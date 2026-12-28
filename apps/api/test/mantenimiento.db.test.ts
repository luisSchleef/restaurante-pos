import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  comandas,
  cuentas,
  detallePedido,
  mesas,
  operaciones,
  pagos,
  pedidos,
  productos,
  sesiones,
  usuarios,
} from "@mesa-pos/database";
import {
  iniciarMantenimientoPeriodico,
  limpiarDatosExpirados,
  POLITICA_RETENCION_DEFECTO,
} from "../src/compartido/mantenimiento";
import {
  cobrarCuenta,
  enviarPedido,
  resolverPedido,
  type Actor,
} from "../src/modulos/salon";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

const HORA_MS = 60 * 60 * 1000;
const DIA_MS = 24 * HORA_MS;
const BASE_MS = Date.parse("2026-12-10T12:00:00.000Z");

let ana: Actor;
let admin: Actor;
let mesa4Id: string;
let mesa5Id: string;
let platoId: string;

async function limpiarYSembrar() {
  await dbPruebas.limpiar();

  const [uAna, uAdmin] = await db
    .insert(usuarios)
    .values([
      { nombre: "Ana", rol: "mesero", credencialHash: "hash-ana" },
      {
        nombre: "Administración",
        rol: "administrador",
        usuario: "admin",
        credencialHash: "hash-admin",
      },
    ])
    .returning();

  ana = { id: uAna!.id, rol: "mesero" };
  admin = { id: uAdmin!.id, rol: "administrador" };

  const [m4, m5] = await db
    .insert(mesas)
    .values([{ numero: 4 }, { numero: 5 }])
    .returning();
  mesa4Id = m4!.id;
  mesa5Id = m5!.id;

  const [pPlato] = await db
    .insert(productos)
    .values({ nombre: "Pollo con papas", precio: 6000 })
    .returning();
  platoId = pPlato!.id;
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

describe("Retención de sesiones y operaciones de idempotencia", () => {
  test("purga sesiones expiradas/revocadas y operaciones antiguas de cuentas cerradas sin tocar historial ni cuentas abiertas", async () => {
    const t0 = new Date(BASE_MS);

    await db.insert(sesiones).values([
      {
        usuarioId: ana.id,
        tokenHash: "hash-activa",
        creadoEn: t0,
        expiraEn: new Date(BASE_MS + 10 * DIA_MS),
        revocadaEn: null,
      },
      {
        usuarioId: ana.id,
        tokenHash: "hash-expirada",
        creadoEn: new Date(BASE_MS - 2 * DIA_MS),
        expiraEn: new Date(BASE_MS - DIA_MS),
        revocadaEn: null,
      },
      {
        usuarioId: admin.id,
        tokenHash: "hash-revocada",
        creadoEn: t0,
        expiraEn: new Date(BASE_MS + 10 * DIA_MS),
        revocadaEn: t0,
      },
    ]);

    const r1 = await enviarPedido(db, {
      actor: ana,
      clave: "cerrada-enviar",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 2 }],
      ahora: t0,
    });
    const ent1 = await resolverPedido(db, {
      actor: ana,
      clave: "cerrada-entregar",
      pedidoId: r1.pedidoId!,
      tipo: "entregar",
      versionVista: r1.version,
      ahora: t0,
    });
    const cobro1 = await cobrarCuenta(db, {
      actor: admin,
      clave: "cerrada-cobrar",
      cuentaId: r1.cuentaId,
      versionVista: ent1.version,
      medio: "efectivo",
      importe: 12000,
      ahora: t0,
    });

    const rAbierta = await enviarPedido(db, {
      actor: ana,
      clave: "abierta-antigua",
      mesaId: mesa5Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
      ahora: t0,
    });

    const t5 = new Date(BASE_MS + 5 * DIA_MS);
    const rReciente = await enviarPedido(db, {
      actor: ana,
      clave: "reciente-enviar",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
      ahora: t5,
    });
    const entReciente = await resolverPedido(db, {
      actor: ana,
      clave: "reciente-entregar",
      pedidoId: rReciente.pedidoId!,
      tipo: "entregar",
      versionVista: rReciente.version,
      ahora: t5,
    });
    await cobrarCuenta(db, {
      actor: admin,
      clave: "reciente-cobrar",
      cuentaId: rReciente.cuentaId,
      versionVista: entReciente.version,
      medio: "debito",
      importe: 6000,
      ahora: t5,
    });

    const t8 = new Date(BASE_MS + 8 * DIA_MS);
    const res = await limpiarDatosExpirados(db, { ahora: t8 });
    expect(res.sesionesEliminadas).toBe(2);
    expect(res.operacionesEliminadas).toBe(3);

    const sesionesRestantes = await db.select().from(sesiones);
    expect(sesionesRestantes.map((s) => s.tokenHash)).toEqual(["hash-activa"]);

    const opsRestantes = await db.select().from(operaciones);
    expect(opsRestantes.map((o) => o.clave).sort()).toEqual([
      "abierta-antigua",
      "reciente-cobrar",
      "reciente-entregar",
      "reciente-enviar",
    ]);

    expect(await db.select().from(cuentas)).toHaveLength(3);
    expect(await db.select().from(pedidos)).toHaveLength(3);
    expect(await db.select().from(detallePedido)).toHaveLength(3);
    expect(await db.select().from(pagos)).toHaveLength(2);
    expect(await db.select().from(comandas)).toHaveLength(3);

    const reintentoReciente = await enviarPedido(db, {
      actor: ana,
      clave: "reciente-enviar",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
      ahora: t8,
    });
    expect(reintentoReciente).toEqual(rReciente);
    expect(await db.select().from(cuentas)).toHaveLength(3);

    const reintentoAbierta = await enviarPedido(db, {
      actor: ana,
      clave: "abierta-antigua",
      mesaId: mesa5Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
      ahora: t8,
    });
    expect(reintentoAbierta).toEqual(rAbierta);

    await expect(
      enviarPedido(db, {
        actor: ana,
        clave: "cerrada-ronda-tardia",
        mesaId: mesa4Id,
        cuentaEsperadaId: r1.cuentaId,
        versionVista: ent1.version,
        lineas: [{ productoId: platoId, cantidad: 1 }],
        ahora: t8,
      }),
    ).rejects.toMatchObject({ estadoHttp: 409, codigo: "CUENTA_CERRADA" });

    await expect(
      resolverPedido(db, {
        actor: ana,
        clave: "cerrada-entregar",
        pedidoId: r1.pedidoId!,
        tipo: "entregar",
        versionVista: r1.version,
        ahora: t8,
      }),
    ).rejects.toMatchObject({ estadoHttp: 409, codigo: "CUENTA_CERRADA" });

    await expect(
      cobrarCuenta(db, {
        actor: admin,
        clave: "cerrada-cobrar",
        cuentaId: cobro1.cuentaId,
        versionVista: ent1.version,
        medio: "efectivo",
        importe: 12000,
        ahora: t8,
      }),
    ).rejects.toMatchObject({ estadoHttp: 409, codigo: "CUENTA_CERRADA" });

    expect(await db.select().from(pagos)).toHaveLength(2);
    expect(await db.select().from(pedidos)).toHaveLength(3);
  });

  test("drena múltiples lotes en una corrida respetando maxLotes, valida opciones y maneja fallos del programador", async () => {
    const t0 = new Date(BASE_MS);
    await db.insert(sesiones).values(
      Array.from({ length: 5 }, (_, idx) => ({
        usuarioId: ana.id,
        tokenHash: `exp-${idx + 1}`,
        creadoEn: t0,
        expiraEn: new Date(BASE_MS + (idx + 1) * 1000),
      })),
    );
    await db.insert(operaciones).values(
      Array.from({ length: 5 }, (_, idx) => ({
        actorId: ana.id,
        clave: `op-exp-${idx + 1}`,
        huella: `h-${idx + 1}`,
        estadoHttp: 201,
        respuesta: { cuentaId: "00000000-0000-0000-0000-000000000001" },
        creadoEn: new Date(BASE_MS - 10 * DIA_MS + idx * 1000),
      })),
    );

    const tDespues = new Date(BASE_MS + DIA_MS);
    const primera = await limpiarDatosExpirados(db, {
      ahora: tDespues,
      loteMax: 2,
      maxLotes: 2,
    });
    expect(primera).toEqual({
      sesionesEliminadas: 4,
      operacionesEliminadas: 4,
    });

    const segunda = await limpiarDatosExpirados(db, {
      ahora: tDespues,
      loteMax: 2,
      maxLotes: 5,
    });
    expect(segunda).toEqual({
      sesionesEliminadas: 1,
      operacionesEliminadas: 1,
    });

    await expect(
      limpiarDatosExpirados(db, { ahora: tDespues, loteMax: 0 }),
    ).rejects.toThrow(RangeError);
    await expect(
      limpiarDatosExpirados(db, { ahora: tDespues, maxLotes: 0 }),
    ).rejects.toThrow(RangeError);
    await expect(
      limpiarDatosExpirados(db, {
        ahora: tDespues,
        retencionOperacionesMs: -1,
      }),
    ).rejects.toThrow(RangeError);

    expect(POLITICA_RETENCION_DEFECTO.retencionOperacionesMs).toBe(7 * DIA_MS);
    expect(POLITICA_RETENCION_DEFECTO.intervaloMs).toBe(6 * HORA_MS);
    expect(POLITICA_RETENCION_DEFECTO.maxLotes).toBe(50);

    const errores: unknown[] = [];
    const control = iniciarMantenimientoPeriodico(
      {
        execute: () => Promise.reject(new Error("fallo temporal db")),
      },
      {
        intervaloMs: 60_000,
        registrarError: (err) => errores.push(err),
      },
    );
    await new Promise((r) => setTimeout(r, 20));
    control.detener();
    expect(errores.length).toBeGreaterThanOrEqual(1);
  });
});
