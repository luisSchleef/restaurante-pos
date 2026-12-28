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
  mesas,
  pedidos,
  productos,
  usuarios,
} from "@mesa-pos/database";
import { crearApp } from "../src/app";
import { crearGuardiasSeguridad } from "../src/compartido/seguridad";
import { resolverConfigApp } from "../src/config";
import { crearHubTiempoReal } from "../src/http/websocket";
import { crearLimitadorIntentos } from "../src/modulos/auth";
import {
  crearEsperadorPruebasImpresion,
  rutasImpresion,
  sincronizarConectorImpresion,
} from "../src/modulos/impresion";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

const TOKEN_IMPRESION = "token-cocina-admin-test";
let relojMs = Date.now();
let app: ReturnType<typeof crearApp>;
let mesa1Id: string;
let platoId: string;

function extraerCookie(res: Response): string {
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function pedir(
  ruta: string,
  opciones: {
    metodo?: string;
    cookie?: string;
    token?: string;
    body?: unknown;
    instancia?: ReturnType<typeof crearApp>;
  } = {},
) {
  const headers: Record<string, string> = { host: "localhost" };
  if (opciones.cookie) headers.cookie = opciones.cookie;
  if (opciones.token) headers.authorization = `Bearer ${opciones.token}`;
  if (opciones.body !== undefined) headers["content-type"] = "application/json";

  const target = opciones.instancia ?? app;
  const res = await target.handle(
    new Request(`http://localhost${ruta}`, {
      method: opciones.metodo ?? "GET",
      headers,
      body:
        opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
    }),
  );
  const data = await res.json().catch(() => null);
  return { status: res.status, data, res };
}

async function loginPin(pin: string) {
  const r = await pedir("/api/auth/pin", { metodo: "POST", body: { pin } });
  expect(r.status).toBe(200);
  return extraerCookie(r.res);
}

async function loginAdmin() {
  const r = await pedir("/api/auth/admin", {
    metodo: "POST",
    body: { usuario: "admin", clave: "admin1234" },
  });
  expect(r.status).toBe(200);
  return extraerCookie(r.res);
}

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  relojMs = Date.parse("2026-12-27T20:00:00.000Z");
  await dbPruebas.limpiar();

  const [hashAna, hashAdmin] = await Promise.all([
    Bun.password.hash("1111", { algorithm: "argon2id" }),
    Bun.password.hash("admin1234", { algorithm: "argon2id" }),
  ]);

  await db.insert(usuarios).values([
    { nombre: "Ana", rol: "mesero", credencialHash: hashAna },
    {
      nombre: "Administración",
      rol: "administrador",
      usuario: "admin",
      credencialHash: hashAdmin,
    },
  ]);

  const [m1] = await db.insert(mesas).values({ numero: 1 }).returning();
  mesa1Id = m1!.id;

  const [pPlato] = await db
    .insert(productos)
    .values({ nombre: "Pollo con papas", precio: 6000 })
    .returning();
  platoId = pPlato!.id;

  app = crearApp({
    db,
    ahora: () => new Date(relojMs),
    limitador: crearLimitadorIntentos(),
    cookieSecure: false,
    tokenImpresion: TOKEN_IMPRESION,
    politicaDestinoImpresion: "lan",
    timeoutPruebaImpresionMs: 600,
  });
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("Configuración de impresión desde administración, sincronización y pruebas", () => {
  test("protege rutas de administración y conector y no expone configuración en /api/configuracion", async () => {
    const cookieMesero = await loginPin("1111");
    const cookieAdmin = await loginAdmin();

    // Rutas de admin bloqueadas para anónimo, mesero y token de conector
    for (const ruta of [
      { path: "/api/admin/impresion", metodo: "GET" },
      {
        path: "/api/admin/impresion",
        metodo: "PATCH",
        body: {
          nombre: "Cocina",
          host: "192.168.1.50",
          puerto: 9100,
          papel: 80,
          activa: true,
        },
      },
      { path: "/api/admin/impresion/probar-conexion", metodo: "POST" },
      { path: "/api/admin/impresion/ticket-prueba", metodo: "POST" },
    ]) {
      expect(
        (await pedir(ruta.path, { metodo: ruta.metodo, body: ruta.body }))
          .status,
      ).toBe(401);
      expect(
        (
          await pedir(ruta.path, {
            metodo: ruta.metodo,
            cookie: cookieMesero,
            body: ruta.body,
          })
        ).status,
      ).toBe(403);
      expect(
        (
          await pedir(ruta.path, {
            metodo: ruta.metodo,
            token: TOKEN_IMPRESION,
            body: ruta.body,
          })
        ).status,
      ).toBe(401);
    }

    // Rutas de conector bloqueadas para admin, mesero y anónimo
    expect(
      (await pedir("/api/impresion/sincronizar", { metodo: "POST" })).status,
    ).toBe(401);
    expect(
      (
        await pedir("/api/impresion/sincronizar", {
          metodo: "POST",
          cookie: cookieAdmin,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await pedir("/api/impresion/sincronizar", {
          metodo: "POST",
          cookie: cookieMesero,
        })
      ).status,
    ).toBe(401);

    // Guardar configuración como admin
    const guardado = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: "192.168.1.50",
        puerto: 9100,
        papel: 80,
        activa: true,
      },
    });
    expect(guardado.status).toBe(200);

    // Ruta pública /api/configuracion NO expone nada de impresión ni secretos
    const pub = await pedir("/api/configuracion");
    expect(pub.status).toBe(200);
    expect(Object.keys(pub.data).sort()).toEqual([
      "nombreRestaurante",
      "zonaHoraria",
    ]);
    expect(JSON.stringify(pub.data)).not.toContain("192.168.1.50");
    expect(JSON.stringify(pub.data)).not.toContain(TOKEN_IMPRESION);
  });

  test("valida destinos autorizados en API según política LAN y solo_loopback", async () => {
    const cookieAdmin = await loginAdmin();

    // Rechaza destinos públicos, metadata, loopback, hostnames y activar sin IP bajo política LAN
    for (const hostInvalido of [
      "8.8.8.8",
      "169.254.169.254",
      "127.0.0.1",
      "localhost",
      "db",
      "172.32.0.1",
      "http://192.168.1.50",
    ]) {
      const r = await pedir("/api/admin/impresion", {
        metodo: "PATCH",
        cookie: cookieAdmin,
        body: {
          nombre: "Cocina",
          host: hostInvalido,
          puerto: 9100,
          papel: 80,
          activa: true,
        },
      });
      expect(r.status, hostInvalido).toBe(400);
    }

    const sinHostActiva = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: null,
        puerto: 9100,
        papel: 80,
        activa: true,
      },
    });
    expect(sinHostActiva.status).toBe(400);

    // Acepta IPv4 privada RFC 1918
    const lanOk = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina Caliente",
        host: "10.20.30.40",
        puerto: 9100,
        papel: 58,
        activa: true,
      },
    });
    expect(lanOk.status).toBe(200);
    expect(lanOk.data.configuracion).toMatchObject({
      configurada: true,
      nombre: "Cocina Caliente",
      host: "10.20.30.40",
      puerto: 9100,
      papel: 58,
      activa: true,
    });

    // Política solo_loopback (dev): acepta 127.0.0.1 y rechaza IP LAN real
    const appDev = crearApp({
      db,
      ahora: () => new Date(relojMs),
      limitador: crearLimitadorIntentos(),
      cookieSecure: false,
      tokenImpresion: TOKEN_IMPRESION,
      politicaDestinoImpresion: "solo_loopback",
    });

    const devLanRechazada = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      instancia: appDev,
      body: {
        nombre: "Cocina",
        host: "192.168.1.50",
        puerto: 9100,
        papel: 80,
        activa: true,
      },
    });
    expect(devLanRechazada.status).toBe(400);

    const devLoopbackOk = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      instancia: appDev,
      body: {
        nombre: "Simulador",
        host: "127.0.0.1",
        puerto: 9100,
        papel: 80,
        activa: true,
      },
    });
    expect(devLoopbackOk.status).toBe(200);
  });

  test("latido del conector, configuración desde admin, desactivación y tratamiento de cola", async () => {
    const cookieAdmin = await loginAdmin();
    const cookieMesero = await loginPin("1111");

    // 1. Conector sincroniza antes de que exista configuración en admin
    const sync1 = await pedir("/api/impresion/sincronizar", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(sync1.status).toBe(200);
    expect(sync1.data.configuracion).toBeNull();
    expect(sync1.data.prueba).toBeNull();

    const estado1 = await pedir("/api/admin/impresion", {
      cookie: cookieAdmin,
    });
    expect(estado1.status).toBe(200);
    expect(estado1.data.conector).toMatchObject({
      conectado: true,
    });
    expect(estado1.data.conector.ultimaComunicacionEn).not.toBeNull();

    // 2. Al pasar > 15s sin latido, el conector figura desconectado
    relojMs += 20_000;
    const estadoDesconectado = await pedir("/api/admin/impresion", {
      cookie: cookieAdmin,
    });
    expect(estadoDesconectado.data.conector.conectado).toBe(false);
    expect(
      estadoDesconectado.data.conector.ultimaComunicacionEn,
    ).not.toBeNull();

    // 3. Admin guarda configuración desactivada -> pausa la cola
    const guardarDesactivada = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: "192.168.1.60",
        puerto: 9100,
        papel: 58,
        activa: false,
      },
    });
    expect(guardarDesactivada.status).toBe(200);

    // Conector sincroniza en caliente y recibe la nueva configuración desactivada
    const sync2 = await pedir("/api/impresion/sincronizar", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(sync2.data.configuracion).toMatchObject({
      host: "192.168.1.60",
      puerto: 9100,
      papel: 58,
      activa: false,
    });

    // Mesero puede seguir tomando pedidos; la comanda queda pendiente y no se reserva
    const pedidoRes = await pedir(`/api/mesas/${mesa1Id}/pedidos`, {
      metodo: "POST",
      cookie: cookieMesero,
      body: {
        clave: "ped-cola-pausada",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: platoId, cantidad: 1 }],
      },
    });
    expect(pedidoRes.status).toBe(201);

    const sigPausada = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(sigPausada.status).toBe(200);
    expect(sigPausada.data.comanda).toBeNull();

    const estadoCola = await pedir("/api/admin/impresion", {
      cookie: cookieAdmin,
    });
    expect(estadoCola.data.pendientesEnCola).toBe(1);

    // 4. Al reactivar impresión, la comanda pendiente se reserva normalmente
    await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: "192.168.1.60",
        puerto: 9100,
        papel: 58,
        activa: true,
      },
    });

    const sigActiva = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(sigActiva.status).toBe(200);
    expect(sigActiva.data.comanda).not.toBeNull();
    expect(sigActiva.data.comanda.pedidoId).toBe(pedidoRes.data.pedidoId);
  });

  test("ejecuta pruebas de conexión y ticket sin pedidos ficticios, evita duplicados y falla limpio si conector no responde", async () => {
    const cookieAdmin = await loginAdmin();

    await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: "192.168.1.70",
        puerto: 9100,
        papel: 80,
        activa: false,
      },
    });

    // 1. Sin conector activo, la prueba expira sin falso éxito y no queda pendiente para ejecución tardía
    const sinConector = await pedir("/api/admin/impresion/probar-conexion", {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(sinConector.status).toBe(200);
    expect(sinConector.data.prueba).toMatchObject({
      tipo: "conexion",
      estado: "expirada",
      ok: false,
    });
    expect(sinConector.data.prueba.mensaje).toContain("conector");

    const syncTardio = await pedir("/api/impresion/sincronizar", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(syncTardio.data.prueba).toBeNull();

    // 2. Con conector activo: lanza prueba de ticket, bloquea duplicado concurrente y confirma resultado sin crear pedidos/comandas
    const promesaTicket = pedir("/api/admin/impresion/ticket-prueba", {
      metodo: "POST",
      cookie: cookieAdmin,
    });

    // Esperar brevemente a que la prueba quede registrada en BD
    await Bun.sleep(40);

    const duplicada = await pedir("/api/admin/impresion/probar-conexion", {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(duplicada.status).toBe(409);

    const syncConector = await pedir("/api/impresion/sincronizar", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(syncConector.data.prueba).toMatchObject({
      tipo: "ticket",
      host: "192.168.1.70",
      puerto: 9100,
      papel: 80,
      nombreImpresora: "Cocina",
    });

    const rep = await pedir(
      `/api/impresion/pruebas/${syncConector.data.prueba.id}/resultado`,
      {
        metodo: "POST",
        token: TOKEN_IMPRESION,
        body: { ok: true, mensaje: "Ticket de prueba impreso correctamente" },
      },
    );
    expect(rep.status).toBe(200);

    const resultadoTicket = await promesaTicket;
    expect(resultadoTicket.status).toBe(200);
    expect(resultadoTicket.data.prueba).toMatchObject({
      tipo: "ticket",
      estado: "completada",
      ok: true,
      mensaje: "Ticket de prueba impreso correctamente",
    });

    // No se crearon pedidos ni comandas ficticias
    expect(await db.select().from(pedidos)).toHaveLength(0);
    expect(await db.select().from(comandas)).toHaveLength(0);
  });

  test("durante pausa /sincronizar expira reservas vencidas a incierta, libera esperaOriginal y notifica salon sin reclamar trabajo ni redundar en ciclo activo", async () => {
    const cookieAdmin = await loginAdmin();
    const cookieMesero = await loginPin("1111");

    // 1. Activar impresión y crear pedido de 2 unidades
    const cfgActiva = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: "192.168.1.80",
        puerto: 9100,
        papel: 80,
        activa: true,
      },
    });
    expect(cfgActiva.status).toBe(200);

    const pedidoRes = await pedir(`/api/mesas/${mesa1Id}/pedidos`, {
      metodo: "POST",
      cookie: cookieMesero,
      body: {
        clave: "reg-pausa-1",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: platoId, cantidad: 2 }],
      },
    });
    expect(pedidoRes.status).toBe(201);

    const pendientes = (
      await pedir("/api/pedidos/pendientes", { cookie: cookieMesero })
    ).data.pedidos;
    const lineaId = pendientes[0].lineas[0].lineaId as string;

    // 2. Reservar comanda original con lease de 10 s
    const resOrig = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
      body: { leaseSegundos: 10 },
    });
    expect(resOrig.status).toBe(200);
    const origId = resOrig.data.comanda.id as string;

    // 3. Anulación parcial mientras la original está reservada -> queda con esperaOriginal = true
    const anuRes = await pedir(
      `/api/pedidos/${pedidoRes.data.pedidoId}/anular`,
      {
        metodo: "POST",
        cookie: cookieMesero,
        body: {
          clave: "reg-pausa-anu-1",
          version: pedidoRes.data.version,
          lineas: [{ lineaId, cantidad: 1 }],
        },
      },
    );
    expect(anuRes.status).toBe(200);

    const filasAntes = await db
      .select()
      .from(comandas)
      .where(eq(comandas.pedidoId, pedidoRes.data.pedidoId));
    const anuAntes = filasAntes.find((c) => c.anulacion !== null)!;
    expect(anuAntes.estado).toBe("pendiente");
    expect(anuAntes.esperaOriginal).toBe(true);

    // 4. Verificar que en ciclo activo /sincronizar NO ejecuta expiración redundante
    relojMs += 11_000;
    const syncActivo = await sincronizarConectorImpresion(db, {
      ahora: new Date(relojMs),
    });
    expect(syncActivo.comandasExpiradas).toBe(0);
    const [origTrasSyncActivo] = await db
      .select()
      .from(comandas)
      .where(eq(comandas.id, origId));
    expect(origTrasSyncActivo!.estado).toBe("reservada");

    // 5. Pausar impresión en admin y sincronizar por ruta real /api/impresion/sincronizar SIN llamar /siguiente
    const pausaRes = await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: "192.168.1.80",
        puerto: 9100,
        papel: 80,
        activa: false,
      },
    });
    expect(pausaRes.status).toBe(200);

    const eventosWs: string[] = [];
    const hub = crearHubTiempoReal();
    hub.registrar("ws-test", {
      usuarioId: "admin-ws",
      enviar: (msg) => {
        const parsed = JSON.parse(msg) as { tipo: string };
        eventosWs.push(parsed.tipo);
      },
      cerrar: () => {},
    });

    const cfgRuta = resolverConfigApp({
      db,
      ahora: () => new Date(relojMs),
      limitador: crearLimitadorIntentos(),
      cookieSecure: false,
      tokenImpresion: TOKEN_IMPRESION,
      politicaDestinoImpresion: "lan",
    });
    const appImpresion = rutasImpresion(
      cfgRuta,
      crearGuardiasSeguridad(cfgRuta),
      hub,
      crearEsperadorPruebasImpresion(),
    );

    const syncPausaRes = await appImpresion.handle(
      new Request("http://localhost/api/impresion/sincronizar", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN_IMPRESION}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(syncPausaRes.status).toBe(200);

    // Original expiró a incierta, esperaOriginal se liberó y salon fue notificado
    const [origExpirada] = await db
      .select()
      .from(comandas)
      .where(eq(comandas.id, origId));
    expect(origExpirada!.estado).toBe("incierta");
    expect(origExpirada!.reservadaHasta).toBeNull();
    expect(origExpirada!.ultimoError).toContain("verificar en cocina");

    const [anuLiberada] = await db
      .select()
      .from(comandas)
      .where(eq(comandas.id, anuAntes.id));
    expect(anuLiberada!.estado).toBe("pendiente");
    expect(anuLiberada!.esperaOriginal).toBe(false);
    expect(eventosWs).toContain("salon");

    // Un segundo /sincronizar en pausa no vuelve a notificar salon ni reclama trabajo
    eventosWs.length = 0;
    const syncPausa2 = await appImpresion.handle(
      new Request("http://localhost/api/impresion/sincronizar", {
        method: "POST",
        headers: {
          authorization: `Bearer ${TOKEN_IMPRESION}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(syncPausa2.status).toBe(200);
    expect(eventosWs).not.toContain("salon");

    // 6. Al reactivar impresión, la anulación liberada sale en /siguiente y la original incierta no se duplica
    await pedir("/api/admin/impresion", {
      metodo: "PATCH",
      cookie: cookieAdmin,
      body: {
        nombre: "Cocina",
        host: "192.168.1.80",
        puerto: 9100,
        papel: 80,
        activa: true,
      },
    });

    const sigTrasReactivar = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(sigTrasReactivar.status).toBe(200);
    // Sin header x-mesa-anulaciones no entrega anulaciones; con el header sí entrega A1 y nunca C1
    expect(sigTrasReactivar.data.comanda).toBeNull();

    const sigAnulacionRes = await app.handle(
      new Request("http://localhost/api/impresion/siguiente", {
        method: "POST",
        headers: {
          host: "localhost",
          authorization: `Bearer ${TOKEN_IMPRESION}`,
          "content-type": "application/json",
          "x-mesa-anulaciones": "1",
        },
        body: JSON.stringify({}),
      }),
    );
    expect(sigAnulacionRes.status).toBe(200);
    const sigAnulacionData = (await sigAnulacionRes.json()) as {
      comanda: { id: string; anulacion?: string } | null;
    };
    expect(sigAnulacionData.comanda).toMatchObject({
      id: anuAntes.id,
      anulacion: "parcial",
    });

    const [origFinal] = await db
      .select()
      .from(comandas)
      .where(eq(comandas.id, origId));
    expect(origFinal!.estado).toBe("incierta");
  });
});
