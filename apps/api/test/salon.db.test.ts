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
  comandas,
  cuentas,
  mesas,
  pagos,
  pedidos,
  productos,
  usuarios,
} from "@mesa-pos/database";
import { ErrorApi } from "../src/compartido/errores";
import {
  cobrarCuenta,
  enviarPedido,
  obtenerCuenta,
  resolverPedido,
  type Actor,
} from "../src/modulos/salon";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

let ana: Actor;
let luis: Actor;
let admin: Actor;
let mesa4Id: string;
let platoId: string;
let bebidaId: string;

async function limpiarYSembrar() {
  await dbPruebas.limpiar();

  const [uAna, uLuis, uAdmin] = await db
    .insert(usuarios)
    .values([
      { nombre: "Ana", rol: "mesero", credencialHash: "hash-ana" },
      { nombre: "Luis", rol: "mesero", credencialHash: "hash-luis" },
      {
        nombre: "Administración",
        rol: "administrador",
        usuario: "admin",
        credencialHash: "hash-admin",
      },
    ])
    .returning();

  ana = { id: uAna!.id, rol: "mesero" };
  luis = { id: uLuis!.id, rol: "mesero" };
  admin = { id: uAdmin!.id, rol: "administrador" };

  const [m4] = await db.insert(mesas).values({ numero: 4 }).returning();
  mesa4Id = m4!.id;

  const [pPlato, pBebida] = await db
    .insert(productos)
    .values([
      { nombre: "Pollo con papas", precio: 6000 },
      { nombre: "Bebida 350 ml", precio: 1500 },
    ])
    .returning();
  platoId = pPlato!.id;
  bebidaId = pBebida!.id;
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

describe("Salón persistido en PostgreSQL", () => {
  test("visita completa en dos rondas, snapshot de precio, cobro único y nueva visita aislada", async () => {
    const r1 = await enviarPedido(db, {
      actor: ana,
      clave: "op-r1",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [
        {
          productoId: platoId,
          cantidad: 2,
          nota: "Uno sin cebolla",
          precioVisto: 6000,
        },
        { productoId: bebidaId, cantidad: 1, precioVisto: 1500 },
      ],
    });

    expect(r1.version).toBe(1);
    expect(r1.resumen).toEqual({
      estado: "por_entregar",
      pendientes: 1,
      total: 13500,
    });

    const ent1 = await resolverPedido(db, {
      actor: admin,
      clave: "op-ent1",
      pedidoId: r1.pedidoId!,
      tipo: "entregar",
      versionVista: r1.version,
    });
    expect(ent1.resumen.estado).toBe("por_cobrar");

    // Cambiar precio en catálogo no altera la ronda 1 y exige revisar en la ronda 2
    await db
      .update(productos)
      .set({ precio: 1700 })
      .where(eq(productos.id, bebidaId));

    await expect(
      enviarPedido(db, {
        actor: luis,
        clave: "op-r2-viejo",
        mesaId: mesa4Id,
        cuentaEsperadaId: r1.cuentaId,
        versionVista: ent1.version,
        lineas: [{ productoId: bebidaId, cantidad: 1, precioVisto: 1500 }],
      }),
    ).rejects.toMatchObject({ estadoHttp: 409, codigo: "PRECIO_ACTUALIZADO" });

    const r2 = await enviarPedido(db, {
      actor: luis,
      clave: "op-r2",
      mesaId: mesa4Id,
      cuentaEsperadaId: r1.cuentaId,
      versionVista: ent1.version,
      lineas: [{ productoId: bebidaId, cantidad: 1, precioVisto: 1700 }],
    });
    expect(r2.resumen).toEqual({
      estado: "por_entregar",
      pendientes: 1,
      total: 15200,
    });

    const ent2 = await resolverPedido(db, {
      actor: ana,
      clave: "op-ent2",
      pedidoId: r2.pedidoId!,
      tipo: "entregar",
      versionVista: r2.version,
    });

    const cobro = await cobrarCuenta(db, {
      actor: admin,
      clave: "op-cobro",
      cuentaId: r1.cuentaId,
      versionVista: ent2.version,
      medio: "debito",
      importe: 15200,
    });
    expect(cobro.importe).toBe(15200);
    expect(cobro.resumen.estado).toBe("libre");

    const cerrada = await obtenerCuenta(db, r1.cuentaId);
    expect(cerrada?.abierta).toBe(false);
    expect(cerrada?.pedidos[0]?.enviado.autor).toBe(ana.id);
    expect(cerrada?.pedidos[0]?.resolucion?.autor).toBe(admin.id);
    expect(cerrada?.pedidos[1]?.enviado.autor).toBe(luis.id);
    expect(cerrada?.pago?.autor).toBe(admin.id);

    const comandasRows = await db.select().from(comandas);
    expect(comandasRows).toHaveLength(2);
    const pagosRows = await db.select().from(pagos);
    expect(pagosRows).toHaveLength(1);

    // Nueva visita en la misma mesa crea una cuenta distinta
    const nuevaVisita = await enviarPedido(db, {
      actor: ana,
      clave: "op-visita-2",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: bebidaId, cantidad: 1 }],
    });
    expect(nuevaVisita.cuentaId).not.toBe(r1.cuentaId);
  });

  test("idempotencia: reintentos iguales devuelven el mismo resultado y contenido distinto da 409", async () => {
    const req = {
      actor: ana,
      clave: "doble-toque-1",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
    };

    const [a, b] = await Promise.all([
      enviarPedido(db, req),
      enviarPedido(db, req),
    ]);
    expect(a).toEqual(b);

    expect(await db.select().from(cuentas)).toHaveLength(1);
    expect(await db.select().from(pedidos)).toHaveLength(1);
    expect(await db.select().from(comandas)).toHaveLength(1);

    await expect(
      enviarPedido(db, {
        ...req,
        lineas: [{ productoId: bebidaId, cantidad: 2 }],
      }),
    ).rejects.toMatchObject({ estadoHttp: 409, codigo: "CLAVE_CONFLICTO" });

    // Reintentar un cobro ya cerrado con la misma clave devuelve el pago original
    const ent = await resolverPedido(db, {
      actor: ana,
      clave: "ent-idem",
      pedidoId: a.pedidoId!,
      tipo: "entregar",
      versionVista: a.version,
    });
    const reqCobro = {
      actor: admin,
      clave: "cobro-idem",
      cuentaId: a.cuentaId,
      versionVista: ent.version,
      medio: "efectivo" as const,
      importe: 6000,
    };
    const p1 = await cobrarCuenta(db, reqCobro);
    const p2 = await cobrarCuenta(db, reqCobro);
    expect(p2).toEqual(p1);
    expect(await db.select().from(pagos)).toHaveLength(1);
  });

  test("carrera: dos celulares sobre mesa libre abren una sola cuenta", async () => {
    const resultados = await Promise.allSettled([
      enviarPedido(db, {
        actor: ana,
        clave: "ana-abre",
        mesaId: mesa4Id,
        cuentaEsperadaId: null,
        versionVista: 0,
        lineas: [{ productoId: platoId, cantidad: 1 }],
      }),
      enviarPedido(db, {
        actor: luis,
        clave: "luis-abre",
        mesaId: mesa4Id,
        cuentaEsperadaId: null,
        versionVista: 0,
        lineas: [{ productoId: bebidaId, cantidad: 1 }],
      }),
    ]);

    const ok = resultados.filter((r) => r.status === "fulfilled");
    const err = resultados.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(1);
    expect(err).toHaveLength(1);
    expect((err[0] as PromiseRejectedResult).reason).toBeInstanceOf(ErrorApi);
    expect(
      ((err[0] as PromiseRejectedResult).reason as ErrorApi).estadoHttp,
    ).toBe(409);
    expect(await db.select().from(cuentas)).toHaveLength(1);
  });

  test("carrera: entrega simultánea y cobro simultáneo solo aceptan una escritura", async () => {
    const r1 = await enviarPedido(db, {
      actor: ana,
      clave: "r1-carrera",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
    });

    const entregas = await Promise.allSettled([
      resolverPedido(db, {
        actor: ana,
        clave: "ent-ana",
        pedidoId: r1.pedidoId!,
        tipo: "entregar",
        versionVista: r1.version,
      }),
      resolverPedido(db, {
        actor: luis,
        clave: "ent-luis",
        pedidoId: r1.pedidoId!,
        tipo: "entregar",
        versionVista: r1.version,
      }),
    ]);
    expect(entregas.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(entregas.filter((r) => r.status === "rejected")).toHaveLength(1);

    const cobros = await Promise.allSettled([
      cobrarCuenta(db, {
        actor: ana,
        clave: "cobro-ana",
        cuentaId: r1.cuentaId,
        versionVista: 2,
        medio: "efectivo",
        importe: 6000,
      }),
      cobrarCuenta(db, {
        actor: admin,
        clave: "cobro-admin",
        cuentaId: r1.cuentaId,
        versionVista: 2,
        medio: "transferencia",
        importe: 6000,
      }),
    ]);
    expect(cobros.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(cobros.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(await db.select().from(pagos)).toHaveLength(1);
  });

  test("carrera: cobro simultáneo con nueva ronda rechaza uno y mantiene consistencia", async () => {
    const r1 = await enviarPedido(db, {
      actor: ana,
      clave: "r1-cierre-vs-ronda",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
    });
    const ent = await resolverPedido(db, {
      actor: ana,
      clave: "ent-cierre-vs-ronda",
      pedidoId: r1.pedidoId!,
      tipo: "entregar",
      versionVista: r1.version,
    });

    const carrera = await Promise.allSettled([
      cobrarCuenta(db, {
        actor: admin,
        clave: "cobro-vs-ronda",
        cuentaId: r1.cuentaId,
        versionVista: ent.version,
        medio: "debito",
        importe: 6000,
      }),
      enviarPedido(db, {
        actor: luis,
        clave: "r2-vs-cobro",
        mesaId: mesa4Id,
        cuentaEsperadaId: r1.cuentaId,
        versionVista: ent.version,
        lineas: [{ productoId: bebidaId, cantidad: 1 }],
      }),
    ]);

    expect(carrera.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(carrera.filter((r) => r.status === "rejected")).toHaveLength(1);

    const estado = await obtenerCuenta(db, r1.cuentaId);
    if (estado?.abierta) {
      expect(estado.resumen.total).toBe(7500);
      expect(await db.select().from(pagos)).toHaveLength(0);
    } else {
      expect(estado?.pago?.importe).toBe(6000);
      expect(await db.select().from(pagos)).toHaveLength(1);
    }
  });

  test("anular único pedido cancela comanda pendiente y cierra cuenta sin venta", async () => {
    const r1 = await enviarPedido(db, {
      actor: ana,
      clave: "r1-anular",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
    });

    await expect(
      resolverPedido(db, {
        actor: admin,
        clave: "admin-no-anula",
        pedidoId: r1.pedidoId!,
        tipo: "anular",
        versionVista: r1.version,
      }),
    ).rejects.toMatchObject({ estadoHttp: 403, codigo: "SIN_PERMISO" });

    const anulado = await resolverPedido(db, {
      actor: ana,
      clave: "ana-anula",
      pedidoId: r1.pedidoId!,
      tipo: "anular",
      versionVista: r1.version,
    });
    expect(anulado.resumen).toEqual({
      estado: "libre",
      pendientes: 0,
      total: 0,
    });

    const [comanda] = await db
      .select()
      .from(comandas)
      .where(eq(comandas.pedidoId, r1.pedidoId!));
    expect(comanda?.estado).toBe("cancelada");

    const cuenta = await obtenerCuenta(db, r1.cuentaId);
    expect(cuenta?.abierta).toBe(false);
    expect(await db.select().from(pagos)).toHaveLength(0);
  });

  test("anular pedido cuya comanda ya se imprimió no la marca cancelada", async () => {
    const r1 = await enviarPedido(db, {
      actor: ana,
      clave: "r1-impresa",
      mesaId: mesa4Id,
      cuentaEsperadaId: null,
      versionVista: 0,
      lineas: [{ productoId: platoId, cantidad: 1 }],
    });

    await db
      .update(comandas)
      .set({ estado: "impresa", intentos: 1 })
      .where(eq(comandas.pedidoId, r1.pedidoId!));

    await resolverPedido(db, {
      actor: ana,
      clave: "ana-anula-impresa",
      pedidoId: r1.pedidoId!,
      tipo: "anular",
      versionVista: r1.version,
    });

    const [comanda] = await db
      .select()
      .from(comandas)
      .where(eq(comandas.pedidoId, r1.pedidoId!));
    expect(comanda?.estado).toBe("impresa");
  });

  test("índice único parcial de PostgreSQL impide dos cuentas abiertas en la misma mesa", async () => {
    await db.insert(cuentas).values({ mesaId: mesa4Id, abierta: true });
    let codigoError: string | undefined;
    try {
      await db.insert(cuentas).values({ mesaId: mesa4Id, abierta: true });
    } catch (err) {
      codigoError =
        (err as { code?: string; cause?: { code?: string } }).cause?.code ??
        (err as { code?: string }).code;
    }
    expect(codigoError).toBe("23505");
  });
});
