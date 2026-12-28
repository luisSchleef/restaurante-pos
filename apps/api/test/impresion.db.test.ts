import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { eq } from "@mesa-pos/database/orm";
import { comandas, mesas, productos, usuarios } from "@mesa-pos/database";
import { crearApp } from "../src/app";
import { crearLimitadorIntentos } from "../src/modulos/auth";
import { procesarSiguiente } from "../../impresion/src/worker";
import type { DestinoImpresion } from "../../impresion/src/transporte";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

const TOKEN_IMPRESION = "token-cocina-secreto-test";
let relojMs = Date.now();
let app: ReturnType<typeof crearApp>;
let mesa4Id: string;
let platoId: string;
let bebidaId: string;

function extraerCookie(res: Response): string {
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
}

async function pedir(
  ruta: string,
  opciones: {
    metodo?: string;
    cookie?: string;
    token?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = {
    host: "localhost",
    ...opciones.headers,
  };
  if (opciones.cookie) headers.cookie = opciones.cookie;
  if (opciones.token) headers.authorization = `Bearer ${opciones.token}`;
  if (opciones.body !== undefined) headers["content-type"] = "application/json";

  const res = await app.handle(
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

function fetchApp(): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const req =
      input instanceof Request ? input : new Request(String(input), init);
    return app.handle(req);
  }) as typeof fetch;
}

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  relojMs = Date.parse("2026-12-22T18:00:00.000Z");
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

  app = crearApp({
    db,
    ahora: () => new Date(relojMs),
    limitador: crearLimitadorIntentos(),
    cookieSecure: false,
    tokenImpresion: TOKEN_IMPRESION,
  });
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("Cola de impresión, conector y recuperación", () => {
  test("aísla credenciales entre conector, mesero y administración", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();

    expect(
      (await pedir("/api/impresion/siguiente", { metodo: "POST" })).status,
    ).toBe(401);
    expect(
      (
        await pedir("/api/impresion/siguiente", {
          metodo: "POST",
          cookie: cookieAna,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await pedir("/api/impresion/siguiente", {
          metodo: "POST",
          cookie: cookieAdmin,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await pedir("/api/impresion/siguiente", {
          metodo: "POST",
          token: "token-incorrecto",
        })
      ).status,
    ).toBe(401);

    expect((await pedir("/api/mesas", { token: TOKEN_IMPRESION })).status).toBe(
      401,
    );
    expect(
      (await pedir("/api/ventas", { token: TOKEN_IMPRESION })).status,
    ).toBe(401);

    const ok = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(ok.status).toBe(200);
    expect(ok.data.comanda).toBeNull();

    const appSinToken = crearApp({ db, tokenImpresion: "" });
    const res503 = await appSinToken.handle(
      new Request("http://localhost/api/impresion/siguiente", {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN_IMPRESION}` },
      }),
    );
    expect(res503.status).toBe(503);
  });

  test("dos rondas en orden, concurrencia SKIP LOCKED, sin papel y recuperación", async () => {
    const cookieAna = await loginPin("1111");

    const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: cookieAna,
      body: {
        clave: "imp-r1",
        cuentaId: null,
        version: 0,
        lineas: [
          { productoId: platoId, cantidad: 2, nota: "1 sin cebolla" },
          { productoId: bebidaId, cantidad: 1 },
        ],
      },
    });
    expect(r1.status).toBe(201);

    const destinoSinPapel: DestinoImpresion = {
      descripcion: "mock-sin-papel",
      async enviar() {
        return { resultado: "fallo", error: "Impresora sin papel" };
      },
    };
    const fallo = await procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      destino: destinoSinPapel,
      fetchFn: fetchApp(),
    });
    expect(fallo).toMatchObject({
      procesada: true,
      resultado: "fallo",
      error: "Impresora sin papel",
    });

    const cuentaConError = await pedir(`/api/cuentas/${r1.data.cuentaId}`, {
      cookie: cookieAna,
    });
    expect(cuentaConError.data.cuenta.pedidos[0].comandaEstado).toBe(
      "pendiente",
    );
    expect(cuentaConError.data.cuenta.pedidos[0].comandaError).toBe(
      "Impresora sin papel",
    );

    const [resA, resB] = await Promise.all([
      pedir("/api/impresion/siguiente", {
        metodo: "POST",
        token: TOKEN_IMPRESION,
      }),
      pedir("/api/impresion/siguiente", {
        metodo: "POST",
        token: TOKEN_IMPRESION,
      }),
    ]);
    const reservadas = [resA.data.comanda, resB.data.comanda].filter(Boolean);
    expect(reservadas).toHaveLength(1);
    expect(reservadas[0].esCopia).toBe(false);

    const rep = await pedir(`/api/impresion/${reservadas[0].id}/resultado`, {
      metodo: "POST",
      token: TOKEN_IMPRESION,
      body: { resultado: "impresa" },
    });
    expect(rep.status).toBe(200);
    expect(rep.data.comanda.estado).toBe("impresa");

    const r2 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: cookieAna,
      body: {
        clave: "imp-r2",
        cuentaId: r1.data.cuentaId,
        version: r1.data.version,
        lineas: [{ productoId: bebidaId, cantidad: 1 }],
      },
    });
    expect(r2.status).toBe(201);

    const recibidos: string[] = [];
    const destinoOk: DestinoImpresion = {
      descripcion: "mock-ok",
      async enviar(bytes) {
        recibidos.push(Buffer.from(bytes).toString("latin1"));
        return { resultado: "impresa" };
      },
    };
    const ciclo2 = await procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      destino: destinoOk,
      fetchFn: fetchApp(),
    });
    expect(ciclo2).toMatchObject({ procesada: true, resultado: "impresa" });
    expect(recibidos).toHaveLength(1);
    expect(recibidos[0]).toContain("Pedido #2");
    expect(recibidos[0]).toContain("1 x Bebida 350 ml");
    expect(recibidos[0]).not.toContain("Pollo con papas");

    await pedir(`/api/pedidos/${r1.data.pedidoId}/entregar`, {
      metodo: "POST",
      cookie: cookieAna,
      body: { clave: "ent-1", version: r2.data.version },
    });
    const ent2 = await pedir(`/api/pedidos/${r2.data.pedidoId}/entregar`, {
      metodo: "POST",
      cookie: cookieAna,
      body: { clave: "ent-2", version: r2.data.version + 1 },
    });
    const pago = await pedir(`/api/cuentas/${r1.data.cuentaId}/pagos`, {
      metodo: "POST",
      cookie: cookieAna,
      body: {
        clave: "pago-1",
        version: ent2.data.version,
        medio: "efectivo",
        importe: 15000,
      },
    });
    expect(pago.status).toBe(201);

    const nadaMas = await procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      destino: destinoOk,
      fetchFn: fetchApp(),
    });
    expect(nadaMas).toEqual({ procesada: false });
  });

  test("reserva vencida pasa a incierta, no se reimprime sola y solo admin autoriza copia", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();

    const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: cookieAna,
      body: {
        clave: "inc-1",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: platoId, cantidad: 1 }],
      },
    });

    const reservada = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
      body: { leaseSegundos: 10 },
    });
    expect(reservada.data.comanda).not.toBeNull();

    relojMs += 11_000;
    const siguiente = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(siguiente.data.comanda).toBeNull();

    const [fila] = await db
      .select()
      .from(comandas)
      .where(eq(comandas.id, reservada.data.comanda.id));
    expect(fila!.estado).toBe("incierta");

    const tardio = await pedir(
      `/api/impresion/${reservada.data.comanda.id}/resultado`,
      {
        metodo: "POST",
        token: TOKEN_IMPRESION,
        body: { resultado: "impresa" },
      },
    );
    expect(tardio.status).toBe(409);

    const meseroIntenta = await pedir(
      `/api/admin/pedidos/${r1.data.pedidoId}/reimprimir`,
      { metodo: "POST", cookie: cookieAna },
    );
    expect(meseroIntenta.status).toBe(403);

    const reimp = await pedir(
      `/api/admin/pedidos/${r1.data.pedidoId}/reimprimir`,
      { metodo: "POST", cookie: cookieAdmin },
    );
    expect(reimp.status).toBe(200);
    expect(reimp.data.comanda.estado).toBe("pendiente");
    expect(reimp.data.comanda.esCopia).toBe(true);

    let ticketCopia = "";
    const cicloCopia = await procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      destino: {
        descripcion: "mock-copia",
        async enviar(bytes) {
          ticketCopia = Buffer.from(bytes).toString("latin1");
          return { resultado: "impresa" };
        },
      },
      fetchFn: fetchApp(),
    });
    expect(cicloCopia).toMatchObject({ procesada: true, resultado: "impresa" });
    expect(ticketCopia).toContain("*** COPIA ***");
  });

  test("anular pedido pendiente cancela su comanda; si estaba reservada y falla antes de enviar, también se cancela", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();

    const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: cookieAna,
      body: {
        clave: "anu-1",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: bebidaId, cantidad: 1 }],
      },
    });
    const anu1 = await pedir(`/api/pedidos/${r1.data.pedidoId}/anular`, {
      metodo: "POST",
      cookie: cookieAna,
      body: { clave: "anu-op-1", version: r1.data.version },
    });
    expect(anu1.status).toBe(200);

    const nada = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(nada.data.comanda).toBeNull();

    const reimpAnulado = await pedir(
      `/api/admin/pedidos/${r1.data.pedidoId}/reimprimir`,
      { metodo: "POST", cookie: cookieAdmin },
    );
    expect(reimpAnulado.status).toBe(409);

    const r2 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: cookieAna,
      body: {
        clave: "anu-2",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: bebidaId, cantidad: 1 }],
      },
    });
    const res2 = await pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
    });
    expect(res2.data.comanda).not.toBeNull();

    await pedir(`/api/pedidos/${r2.data.pedidoId}/anular`, {
      metodo: "POST",
      cookie: cookieAna,
      body: { clave: "anu-op-2", version: r2.data.version },
    });

    const repFallo = await pedir(
      `/api/impresion/${res2.data.comanda.id}/resultado`,
      {
        metodo: "POST",
        token: TOKEN_IMPRESION,
        body: { resultado: "fallo", error: "Impresora sin papel" },
      },
    );
    expect(repFallo.status).toBe(200);
    expect(repFallo.data.comanda.estado).toBe("cancelada");
  });
});

test("anular unidades descuenta solo lo elegido y avisa a cocina una vez", async () => {
  const cookie = await loginPin("1111");
  const post = (ruta: string, body: unknown) =>
    pedir(ruta, { metodo: "POST", cookie, body });
  const r = await post(`/api/mesas/${mesa4Id}/pedidos`, {
    clave: "parcial",
    version: 0,
    cuentaId: null,
    lineas: [
      { productoId: platoId, cantidad: 2, nota: "sin sal" },
      { productoId: bebidaId, cantidad: 1 },
    ],
  });
  const pendientes = async () =>
    (await pedir("/api/pedidos/pendientes", { cookie })).data.pedidos;
  const pedido = (await pendientes())[0];
  const lineaId = pedido.lineas.find(
    (l: { productoId: string }) => l.productoId === platoId,
  ).lineaId;
  expect(lineaId).toBeString();
  const ruta = `/api/pedidos/${r.data.pedidoId}/anular`;
  const body = {
    clave: "quitar",
    version: r.data.version,
    lineas: [{ lineaId, cantidad: 1 }],
  };
  for (const lineas of [
    [{ lineaId, cantidad: 3 }],
    [...body.lineas, ...body.lineas],
    [{ lineaId: crypto.randomUUID(), cantidad: 1 }],
    [],
  ]) {
    expect(
      (await post(ruta, { ...body, lineas })).status,
    ).toBeGreaterThanOrEqual(400);
  }
  const tickets: string[] = [];
  const imprimir = () =>
    procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      fetchFn: fetchApp(),
      destino: {
        descripcion: "prueba",
        async enviar(bytes) {
          tickets.push(Buffer.from(bytes).toString("latin1"));
          return { resultado: "impresa" };
        },
      },
    });
  await imprimir();
  const anulado = await post(ruta, body);
  expect(anulado.data.resumen).toMatchObject({ total: 7500, pendientes: 1 });
  expect((await post(ruta, body)).data).toEqual(anulado.data);
  expect((await pendientes())[0].importe).toBe(7500);
  expect((await pendientes()).length).toBe(1);
  const antiguo = await pedir("/api/impresion/siguiente", {
    metodo: "POST",
    token: TOKEN_IMPRESION,
  });
  expect(antiguo.data.comanda).toBeNull();
  await imprimir();
  expect(tickets[1]).toContain("ANULACIÓN");
  expect(tickets[1]).toContain("1 x Pollo con papas");
  expect(tickets[1]).toContain("sin sal");
  expect(tickets[1]).not.toContain("Bebida");
  expect(await imprimir()).toEqual({ procesada: false });
  expect(
    (await post(ruta, { clave: "resto", version: anulado.data.version })).data
      .resumen.estado,
  ).toBe("libre");
  await imprimir();
  expect(tickets[2]).toContain("1 x Bebida");
  expect(tickets[2]).toContain("1 x Pollo");
});

test("anulación parcial en cola actualiza la comanda original sin ticket extra y espera si está en impresión", async () => {
  const cookie = await loginPin("1111");
  const post = (ruta: string, body: unknown) =>
    pedir(ruta, { metodo: "POST", cookie, body });

  const r1 = await post(`/api/mesas/${mesa4Id}/pedidos`, {
    clave: "cola-parcial",
    version: 0,
    cuentaId: null,
    lineas: [
      { productoId: platoId, cantidad: 2 },
      { productoId: bebidaId, cantidad: 1 },
    ],
  });
  const p1 = (await pedir("/api/pedidos/pendientes", { cookie })).data
    .pedidos[0];
  const lineaPlato1 = p1.lineas.find(
    (l: { productoId: string }) => l.productoId === platoId,
  ).lineaId;

  const an1 = await post(`/api/pedidos/${r1.data.pedidoId}/anular`, {
    clave: "cola-quitar-1",
    version: r1.data.version,
    lineas: [{ lineaId: lineaPlato1, cantidad: 1 }],
  });
  expect(an1.status).toBe(200);

  const tickets: string[] = [];
  const imprimir = () =>
    procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      fetchFn: fetchApp(),
      destino: {
        descripcion: "prueba",
        async enviar(bytes) {
          tickets.push(Buffer.from(bytes).toString("latin1"));
          return { resultado: "impresa" };
        },
      },
    });

  await imprimir();
  expect(tickets).toHaveLength(1);
  expect(tickets[0]).toContain("COCINA");
  expect(tickets[0]).toContain("1 x Pollo con papas");
  expect(tickets[0]).toContain("1 x Bebida 350 ml");
  expect(await imprimir()).toEqual({ procesada: false });

  const r2 = await post(`/api/mesas/${mesa4Id}/pedidos`, {
    clave: "en-vuelo",
    version: an1.data.version,
    cuentaId: r1.data.cuentaId,
    lineas: [{ productoId: platoId, cantidad: 2 }],
  });
  const p2 = (
    await pedir("/api/pedidos/pendientes", { cookie })
  ).data.pedidos.find((p: { id: string }) => p.id === r2.data.pedidoId);
  const lineaPlato2 = p2.lineas[0].lineaId;

  const reservada = await pedir("/api/impresion/siguiente", {
    metodo: "POST",
    token: TOKEN_IMPRESION,
  });
  expect(reservada.data.comanda.pedidoId).toBe(r2.data.pedidoId);

  const an2 = await post(`/api/pedidos/${r2.data.pedidoId}/anular`, {
    clave: "en-vuelo-quitar-1",
    version: r2.data.version,
    lineas: [{ lineaId: lineaPlato2, cantidad: 1 }],
  });
  expect(an2.status).toBe(200);

  expect(await imprimir()).toEqual({ procesada: false });

  const fallo = await pedir(
    `/api/impresion/${reservada.data.comanda.id}/resultado`,
    {
      metodo: "POST",
      token: TOKEN_IMPRESION,
      body: { resultado: "fallo", error: "Sin papel" },
    },
  );
  expect(fallo.status).toBe(200);
  expect(fallo.data.comanda.estado).toBe("pendiente");

  await imprimir();
  expect(tickets).toHaveLength(2);
  expect(tickets[1]).toContain("COCINA");
  expect(tickets[1]).toContain("1 x Pollo con papas");
  expect(await imprimir()).toEqual({ procesada: false });
});

test("avisos de anulaciones parciales múltiples, original distinta y autorización de copia por comanda concreta", async () => {
  const cookieAna = await loginPin("1111");
  const cookieAdmin = await loginAdmin();
  const postAna = (ruta: string, body: unknown) =>
    pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

  const r1 = await postAna(`/api/mesas/${mesa4Id}/pedidos`, {
    clave: "multi-anu-1",
    version: 0,
    cuentaId: null,
    lineas: [
      { productoId: platoId, cantidad: 3 },
      { productoId: bebidaId, cantidad: 2 },
    ],
  });
  expect(r1.status).toBe(201);

  const pend0 = (await pedir("/api/pedidos/pendientes", { cookie: cookieAna }))
    .data.pedidos[0];
  const lineaPlato = pend0.lineas.find(
    (l: { productoId: string }) => l.productoId === platoId,
  ).lineaId;
  const lineaBebida = pend0.lineas.find(
    (l: { productoId: string }) => l.productoId === bebidaId,
  ).lineaId;

  const resOrig = await pedir("/api/impresion/siguiente", {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    headers: { "x-mesa-anulaciones": "1" },
  });
  const origId = resOrig.data.comanda.id as string;
  await pedir(`/api/impresion/${origId}/resultado`, {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    body: { resultado: "incierta", error: "Corte tras envío original" },
  });

  const a1 = await postAna(`/api/pedidos/${r1.data.pedidoId}/anular`, {
    clave: "multi-anu-p1",
    version: r1.data.version,
    lineas: [{ lineaId: lineaPlato, cantidad: 1 }],
  });
  expect(a1.status).toBe(200);

  const a2 = await postAna(`/api/pedidos/${r1.data.pedidoId}/anular`, {
    clave: "multi-anu-p2",
    version: a1.data.version,
    lineas: [{ lineaId: lineaBebida, cantidad: 1 }],
  });
  expect(a2.status).toBe(200);

  const resAnu1 = await pedir("/api/impresion/siguiente", {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    headers: { "x-mesa-anulaciones": "1" },
  });
  const anu1Id = resAnu1.data.comanda.id as string;
  expect(anu1Id).not.toBe(origId);
  await pedir(`/api/impresion/${anu1Id}/resultado`, {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    body: { resultado: "incierta", error: "Sin ACK en anulación 1" },
  });

  const resAnu2 = await pedir("/api/impresion/siguiente", {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    headers: { "x-mesa-anulaciones": "1" },
  });
  const anu2Id = resAnu2.data.comanda.id as string;
  expect(anu2Id).not.toBe(anu1Id);
  await pedir(`/api/impresion/${anu2Id}/resultado`, {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    body: { resultado: "fallo", error: "Sin papel en anulación 2" },
  });

  const cuenta = (
    await pedir(`/api/cuentas/${r1.data.cuentaId}`, { cookie: cookieAna })
  ).data.cuenta;
  expect(cuenta.pedidos[0].comandaId).toBe(origId);
  expect(cuenta.pedidos[0].comandaEstado).toBe("incierta");
  expect(cuenta.pedidos[0].anulacionesComanda).toHaveLength(2);
  expect(cuenta.pedidos[0].anulacionesComanda[0]).toMatchObject({
    id: anu1Id,
    tipo: "parcial",
    estado: "incierta",
    ultimoError: "Sin ACK en anulación 1",
  });
  expect(cuenta.pedidos[0].anulacionesComanda[1]).toMatchObject({
    id: anu2Id,
    tipo: "parcial",
    estado: "pendiente",
    ultimoError: "Sin papel en anulación 2",
  });

  const pendientes = (
    await pedir("/api/pedidos/pendientes", { cookie: cookieAna })
  ).data.pedidos;
  expect(pendientes[0].anulacionesComanda).toHaveLength(2);

  const salon = (await pedir("/api/mesas", { cookie: cookieAna })).data;
  expect(salon.alertasAnulacion).toHaveLength(2);

  const meseroIntenta = await pedir(
    `/api/admin/comandas/${anu1Id}/reimprimir`,
    { metodo: "POST", cookie: cookieAna },
  );
  expect(meseroIntenta.status).toBe(403);

  const reimpAnu1 = await pedir(`/api/admin/comandas/${anu1Id}/reimprimir`, {
    metodo: "POST",
    cookie: cookieAdmin,
  });
  expect(reimpAnu1.status).toBe(200);
  expect(reimpAnu1.data.comanda).toMatchObject({
    id: anu1Id,
    estado: "pendiente",
    esCopia: true,
  });

  const [filaOrig] = await db
    .select()
    .from(comandas)
    .where(eq(comandas.id, origId));
  expect(filaOrig!.estado).toBe("incierta");

  const tickets: string[] = [];
  const imprimir = () =>
    procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      fetchFn: fetchApp(),
      destino: {
        descripcion: "mock",
        async enviar(bytes) {
          tickets.push(Buffer.from(bytes).toString("latin1"));
          return { resultado: "impresa" };
        },
      },
    });

  await imprimir();
  await imprimir();
  expect(tickets).toHaveLength(2);
  expect(
    tickets.some(
      (t) =>
        t.includes("*** COPIA ***") &&
        t.includes("ANULACIÓN") &&
        t.includes("Pollo con papas"),
    ),
  ).toBe(true);
  expect(
    tickets.some(
      (t) =>
        !t.includes("*** COPIA ***") &&
        t.includes("ANULACIÓN") &&
        t.includes("Bebida 350 ml"),
    ),
  ).toBe(true);
  expect(await imprimir()).toEqual({ procesada: false });

  const reimpImpresa = await pedir(`/api/admin/comandas/${anu1Id}/reimprimir`, {
    metodo: "POST",
    cookie: cookieAdmin,
  });
  expect(reimpImpresa.status).toBe(409);
  expect(reimpImpresa.data.codigo).toBe("COMANDA_YA_IMPRESA");
});

test("anulación total que libera la cuenta expone alerta en salón y permite copia de la anulación sin reimprimir la original", async () => {
  const cookieAna = await loginPin("1111");
  const cookieAdmin = await loginAdmin();

  const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
    metodo: "POST",
    cookie: cookieAna,
    body: {
      clave: "liberar-1",
      version: 0,
      cuentaId: null,
      lineas: [{ productoId: platoId, cantidad: 1 }],
    },
  });
  expect(r1.status).toBe(201);

  const tickets: string[] = [];
  const imprimir = () =>
    procesarSiguiente({
      apiUrl: "http://localhost",
      token: TOKEN_IMPRESION,
      fetchFn: fetchApp(),
      destino: {
        descripcion: "mock",
        async enviar(bytes) {
          tickets.push(Buffer.from(bytes).toString("latin1"));
          return { resultado: "impresa" };
        },
      },
    });
  await imprimir();

  const anTotal = await pedir(`/api/pedidos/${r1.data.pedidoId}/anular`, {
    metodo: "POST",
    cookie: cookieAna,
    body: { clave: "liberar-anu", version: r1.data.version },
  });
  expect(anTotal.status).toBe(200);
  expect(anTotal.data.resumen.estado).toBe("libre");

  const resAnu = await pedir("/api/impresion/siguiente", {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    headers: { "x-mesa-anulaciones": "1" },
    body: { leaseSegundos: 10 },
  });
  const anuId = resAnu.data.comanda.id as string;
  relojMs += 11_000;

  const salon = (await pedir("/api/mesas", { cookie: cookieAna })).data;
  expect(salon.mesas[0]).toMatchObject({
    numero: 4,
    estado: "libre",
    cuentaId: null,
  });
  expect(salon.alertasAnulacion).toHaveLength(1);
  expect(salon.alertasAnulacion[0]).toMatchObject({
    id: anuId,
    pedidoId: r1.data.pedidoId,
    tipo: "total",
    estado: "incierta",
  });

  const nada = await pedir("/api/impresion/siguiente", {
    metodo: "POST",
    token: TOKEN_IMPRESION,
    headers: { "x-mesa-anulaciones": "1" },
  });
  expect(nada.data.comanda).toBeNull();

  const reimpOrig = await pedir(
    `/api/admin/pedidos/${r1.data.pedidoId}/reimprimir`,
    { metodo: "POST", cookie: cookieAdmin },
  );
  expect(reimpOrig.status).toBe(409);
  expect(reimpOrig.data.codigo).toBe("PEDIDO_ANULADO");

  const reimpAnu = await pedir(`/api/admin/comandas/${anuId}/reimprimir`, {
    metodo: "POST",
    cookie: cookieAdmin,
  });
  expect(reimpAnu.status).toBe(200);
  expect(reimpAnu.data.comanda).toMatchObject({
    id: anuId,
    estado: "pendiente",
    esCopia: true,
  });

  await imprimir();
  expect(tickets).toHaveLength(2);
  expect(tickets[1]).toContain("*** COPIA ***");
  expect(tickets[1]).toContain("ANULACIÓN");
  expect(tickets[1]).toContain("PEDIDO COMPLETO");

  const salonFinal = (await pedir("/api/mesas", { cookie: cookieAna })).data;
  expect(salonFinal.alertasAnulacion).toHaveLength(0);
});

describe("Original incierta con anulaciones parciales y verificación explícita", () => {
  const siguiente = (body?: { leaseSegundos?: number }) =>
    pedir("/api/impresion/siguiente", {
      metodo: "POST",
      token: TOKEN_IMPRESION,
      headers: { "x-mesa-anulaciones": "1" },
      ...(body ? { body } : {}),
    });

  const reportar = (
    comandaId: string,
    resultado: "impresa" | "fallo" | "incierta",
    error?: string,
  ) =>
    pedir(`/api/impresion/${comandaId}/resultado`, {
      metodo: "POST",
      token: TOKEN_IMPRESION,
      body: error !== undefined ? { resultado, error } : { resultado },
    });

  const crearImpresora = (descripcion: string) => {
    const tickets: string[] = [];
    const imprimir = () =>
      procesarSiguiente({
        apiUrl: "http://localhost",
        token: TOKEN_IMPRESION,
        fetchFn: fetchApp(),
        destino: {
          descripcion,
          async enviar(bytes) {
            tickets.push(Buffer.from(bytes).toString("latin1"));
            return { resultado: "impresa" };
          },
        },
      });
    return { tickets, imprimir };
  };

  async function prepararOriginalIncierta(params: {
    cookieAna: string;
    clave: string;
    lineas: { productoId: string; cantidad: number; nota?: string }[];
    cuentaId?: string | null;
    version?: number;
    errorOriginal?: string;
  }) {
    const pedidoRes = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: params.cookieAna,
      body: {
        clave: params.clave,
        version: params.version ?? 0,
        cuentaId: params.cuentaId ?? null,
        lineas: params.lineas,
      },
    });
    expect(pedidoRes.status).toBe(201);
    const pedido = (
      await pedir("/api/pedidos/pendientes", { cookie: params.cookieAna })
    ).data.pedidos.find(
      (p: { id: string }) => p.id === pedidoRes.data.pedidoId,
    );
    const lineaDe = (productoId: string) =>
      pedido.lineas.find(
        (l: { productoId: string }) => l.productoId === productoId,
      ).lineaId as string;

    const origId = (await siguiente()).data.comanda.id as string;
    await reportar(origId, "incierta", params.errorOriginal);

    return {
      cuentaId: pedidoRes.data.cuentaId as string,
      pedidoId: pedidoRes.data.pedidoId as string,
      version: pedidoRes.data.version as number,
      origId,
      lineaDe,
    };
  }

  test("autorizar copia de original incierta cancela múltiples anulaciones parciales pendientes y evita descontar dos veces", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const { pedidoId, version, origId, lineaDe } =
      await prepararOriginalIncierta({
        cookieAna,
        clave: "copia-multi-orig",
        lineas: [
          { productoId: platoId, cantidad: 3 },
          { productoId: bebidaId, cantidad: 2 },
        ],
        errorOriginal: "Corte tras envío",
      });

    const a1 = await postAna(`/api/pedidos/${pedidoId}/anular`, {
      clave: "copia-multi-a1",
      version,
      lineas: [{ lineaId: lineaDe(platoId), cantidad: 1 }],
    });
    expect(a1.status).toBe(200);

    const a2 = await postAna(`/api/pedidos/${pedidoId}/anular`, {
      clave: "copia-multi-a2",
      version: a1.data.version,
      lineas: [{ lineaId: lineaDe(bebidaId), cantidad: 1 }],
    });
    expect(a2.status).toBe(200);

    const salonAntes = (await pedir("/api/mesas", { cookie: cookieAna })).data;
    expect(salonAntes.alertasAnulacion).toHaveLength(2);

    const reimp = await pedir(`/api/admin/pedidos/${pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(reimp.status).toBe(200);
    expect(reimp.data.comanda).toMatchObject({
      id: origId,
      estado: "pendiente",
      esCopia: true,
    });

    const salonDespues = (await pedir("/api/mesas", { cookie: cookieAna }))
      .data;
    expect(salonDespues.alertasAnulacion).toHaveLength(0);

    const { tickets, imprimir } = crearImpresora("mock-copia-pendientes");
    await imprimir();
    expect(await imprimir()).toEqual({ procesada: false });
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toContain("*** COPIA ***");
    expect(tickets[0]).toContain("2 x Pollo con papas");
    expect(tickets[0]).toContain("1 x Bebida 350 ml");
    expect(tickets[0]).not.toContain("ANULACIÓN");
  });

  test("reconstruye líneas en copia original tras anulación parcial ya impresa, incluida línea llevada a cero con nota", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const { pedidoId, version, lineaDe } = await prepararOriginalIncierta({
      cookieAna,
      clave: "reconst-impresa",
      lineas: [
        { productoId: platoId, cantidad: 2, nota: "sin cebolla" },
        { productoId: bebidaId, cantidad: 1, nota: "sin hielo" },
      ],
    });

    const an1 = await postAna(`/api/pedidos/${pedidoId}/anular`, {
      clave: "reconst-impresa-anu",
      version,
      lineas: [
        { lineaId: lineaDe(platoId), cantidad: 1 },
        { lineaId: lineaDe(bebidaId), cantidad: 1 },
      ],
    });
    expect(an1.status).toBe(200);

    const { tickets, imprimir } = crearImpresora("mock-reconst-impresa");
    await imprimir();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toContain("ANULACIÓN");
    expect(tickets[0]).toContain("1 x Pollo con papas");
    expect(tickets[0]).toContain("1 x Bebida 350 ml");

    const reimp = await pedir(`/api/admin/pedidos/${pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(reimp.status).toBe(200);

    await imprimir();
    expect(await imprimir()).toEqual({ procesada: false });
    expect(tickets).toHaveLength(2);
    expect(tickets[1]).toContain("*** COPIA ***");
    expect(tickets[1]).toContain("2 x Pollo con papas");
    expect(tickets[1]).toContain("* sin cebolla");
    expect(tickets[1]).toContain("1 x Bebida 350 ml");
    expect(tickets[1]).toContain("* sin hielo");
  });

  test("mantiene alerta de anulación incierta y reconstruye cantidades exactas al emitir copia de la original", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const { pedidoId, version, lineaDe } = await prepararOriginalIncierta({
      cookieAna,
      clave: "reconst-incierta",
      lineas: [{ productoId: platoId, cantidad: 3, nota: "bien cocido" }],
    });

    await postAna(`/api/pedidos/${pedidoId}/anular`, {
      clave: "reconst-incierta-anu",
      version,
      lineas: [{ lineaId: lineaDe(platoId), cantidad: 1 }],
    });

    const anuId = (await siguiente()).data.comanda.id as string;
    await reportar(anuId, "incierta", "Corte tras envío");

    const reimp = await pedir(`/api/admin/pedidos/${pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(reimp.status).toBe(200);

    const resCopia = await siguiente();
    expect(resCopia.data.comanda.esCopia).toBe(true);
    expect(resCopia.data.comanda.lineas).toEqual([
      { nombre: "Pollo con papas", cantidad: 3, nota: "bien cocido" },
    ]);
    await reportar(resCopia.data.comanda.id, "impresa");

    const salon = (await pedir("/api/mesas", { cookie: cookieAna })).data;
    expect(salon.alertasAnulacion).toHaveLength(1);
    expect(salon.alertasAnulacion[0]).toMatchObject({
      id: anuId,
      estado: "incierta",
    });
  });

  test("anulación parcial incierta verificada en cocina no descuenta dos veces en copia de original y se distingue de una cancelación nunca enviada", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const { pedidoId, version, lineaDe } = await prepararOriginalIncierta({
      cookieAna,
      clave: "reconst-verificada",
      lineas: [
        { productoId: platoId, cantidad: 3, nota: "bien cocido" },
        { productoId: bebidaId, cantidad: 2, nota: "sin hielo" },
      ],
    });

    const a1 = await postAna(`/api/pedidos/${pedidoId}/anular`, {
      clave: "reconst-verificada-anu1",
      version,
      lineas: [{ lineaId: lineaDe(platoId), cantidad: 1 }],
    });
    expect(a1.status).toBe(200);

    const anu1Id = (await siguiente()).data.comanda.id as string;
    await reportar(anu1Id, "incierta", "Corte tras envío");

    const verif1 = await pedir(`/api/admin/comandas/${anu1Id}/verificar`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(verif1.status).toBe(200);
    expect(verif1.data.comanda).toMatchObject({
      id: anu1Id,
      estado: "impresa",
      ultimoError: null,
    });

    const verifIdemp = await pedir(`/api/admin/comandas/${anu1Id}/verificar`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(verifIdemp.status).toBe(200);
    expect(verifIdemp.data.comanda).toMatchObject({
      id: anu1Id,
      estado: "impresa",
    });

    const reimpVerificada = await pedir(
      `/api/admin/comandas/${anu1Id}/reimprimir`,
      { metodo: "POST", cookie: cookieAdmin },
    );
    expect(reimpVerificada.status).toBe(409);
    expect(reimpVerificada.data.codigo).toBe("COMANDA_YA_IMPRESA");

    expect(
      (await pedir("/api/mesas", { cookie: cookieAna })).data.alertasAnulacion,
    ).toHaveLength(0);
    expect((await siguiente()).data.comanda).toBeNull();

    // Segunda anulación parcial nunca enviada: queda pendiente y debe cancelarse al autorizar copia.
    const a2 = await postAna(`/api/pedidos/${pedidoId}/anular`, {
      clave: "reconst-verificada-anu2",
      version: a1.data.version,
      lineas: [{ lineaId: lineaDe(bebidaId), cantidad: 1 }],
    });
    expect(a2.status).toBe(200);
    const anu2Id = (await pedir("/api/mesas", { cookie: cookieAna })).data
      .alertasAnulacion[0].id as string;

    const reimp = await pedir(`/api/admin/pedidos/${pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(reimp.status).toBe(200);

    const verifCancelada = await pedir(
      `/api/admin/comandas/${anu2Id}/verificar`,
      { metodo: "POST", cookie: cookieAdmin },
    );
    expect(verifCancelada.status).toBe(409);
    expect(verifCancelada.data.codigo).toBe("COMANDA_CANCELADA");

    const resCopia = await siguiente();
    expect(resCopia.data.comanda.esCopia).toBe(true);
    expect(resCopia.data.comanda.lineas).toEqual([
      { nombre: "Pollo con papas", cantidad: 3, nota: "bien cocido" },
      { nombre: "Bebida 350 ml", cantidad: 1, nota: "sin hielo" },
    ]);
    await reportar(resCopia.data.comanda.id, "impresa");
    expect((await siguiente()).data.comanda).toBeNull();
    expect(
      (await pedir("/api/mesas", { cookie: cookieAna })).data.alertasAnulacion,
    ).toHaveLength(0);
  });

  test("anulación parcial reservada al autorizar copia mantiene neto exacto si imprime o si falla antes o después de reservar la copia", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    // Caso 1: anulación reservada -> copia autorizada -> anulación termina impresa -> copia sale con 3
    const r1 = await prepararOriginalIncierta({
      cookieAna,
      clave: "res-anu-impresa",
      lineas: [{ productoId: platoId, cantidad: 3 }],
    });
    const an1 = await postAna(`/api/pedidos/${r1.pedidoId}/anular`, {
      clave: "res-anu-impresa-a1",
      version: r1.version,
      lineas: [{ lineaId: r1.lineaDe(platoId), cantidad: 1 }],
    });
    const resAn1 = await siguiente();
    await pedir(`/api/admin/pedidos/${r1.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    await reportar(resAn1.data.comanda.id, "impresa");
    const copia1 = await siguiente();
    expect(copia1.data.comanda.lineas).toEqual([
      { nombre: "Pollo con papas", cantidad: 3, nota: null },
    ]);
    await reportar(copia1.data.comanda.id, "impresa");

    // Caso 2: anulación reservada -> copia autorizada -> anulación falla ANTES de reservar la copia -> copia sale con 2 y no se reimprime anulación
    const r2 = await prepararOriginalIncierta({
      cookieAna,
      clave: "res-anu-fallo-antes",
      version: an1.data.version,
      cuentaId: r1.cuentaId,
      lineas: [{ productoId: platoId, cantidad: 3 }],
    });
    const an2 = await postAna(`/api/pedidos/${r2.pedidoId}/anular`, {
      clave: "res-anu-fallo-antes-a1",
      version: r2.version,
      lineas: [{ lineaId: r2.lineaDe(platoId), cantidad: 1 }],
    });
    const resAn2 = await siguiente();
    await pedir(`/api/admin/pedidos/${r2.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    const falloAntes = await reportar(
      resAn2.data.comanda.id,
      "fallo",
      "Sin papel",
    );
    expect(falloAntes.data.comanda.estado).toBe("cancelada");

    const copia2 = await siguiente();
    expect(copia2.data.comanda.lineas).toEqual([
      { nombre: "Pollo con papas", cantidad: 2, nota: null },
    ]);
    await reportar(copia2.data.comanda.id, "impresa");
    expect((await siguiente()).data.comanda).toBeNull();

    // Caso 3: anulación reservada -> copia autorizada y reservada con 3 -> anulación falla DESPUÉS -> reintenta como pendiente para cerrar en 2
    const r3 = await prepararOriginalIncierta({
      cookieAna,
      clave: "res-anu-fallo-despues",
      version: an2.data.version,
      cuentaId: r1.cuentaId,
      lineas: [{ productoId: bebidaId, cantidad: 3 }],
    });
    await postAna(`/api/pedidos/${r3.pedidoId}/anular`, {
      clave: "res-anu-fallo-despues-a1",
      version: r3.version,
      lineas: [{ lineaId: r3.lineaDe(bebidaId), cantidad: 1 }],
    });
    const resAn3 = await siguiente();
    await pedir(`/api/admin/pedidos/${r3.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    const copia3 = await siguiente();
    expect(copia3.data.comanda.lineas).toEqual([
      { nombre: "Bebida 350 ml", cantidad: 3, nota: null },
    ]);

    const falloDespues = await reportar(
      resAn3.data.comanda.id,
      "fallo",
      "Tapa abierta",
    );
    expect(falloDespues.data.comanda.estado).toBe("pendiente");

    await reportar(copia3.data.comanda.id, "impresa");
    const reintentoAn3 = await siguiente();
    expect(reintentoAn3.data.comanda.id).toBe(resAn3.data.comanda.id);
    expect(reintentoAn3.data.comanda.anulacion).toBe("parcial");
    expect(reintentoAn3.data.comanda.lineas).toEqual([
      { nombre: "Bebida 350 ml", cantidad: 1, nota: null },
    ]);
  });

  test("segunda copia tras copia en vuelo caída a incierta con anulación en espera impresa reconstruye el neto exacto", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const r1 = await prepararOriginalIncierta({
      cookieAna,
      clave: "segunda-copia-espera",
      lineas: [{ productoId: platoId, cantidad: 2, nota: "sin sal" }],
    });

    await pedir(`/api/admin/pedidos/${r1.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    const primeraCopia = await siguiente({ leaseSegundos: 10 });
    expect(primeraCopia.data.comanda.esCopia).toBe(true);

    await postAna(`/api/pedidos/${r1.pedidoId}/anular`, {
      clave: "segunda-copia-anu",
      version: r1.version,
      lineas: [{ lineaId: r1.lineaDe(platoId), cantidad: 1 }],
    });

    relojMs += 11_000;

    const { tickets, imprimir } = crearImpresora("mock-segunda-copia");

    // Al expirar la primera copia a incierta, se libera e imprime la anulación parcial de 1 unidad
    await imprimir();
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toContain("ANULACIÓN");
    expect(tickets[0]).toContain("1 x Pollo con papas");

    const reimp2 = await pedir(`/api/admin/pedidos/${r1.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(reimp2.status).toBe(200);

    await imprimir();
    expect(await imprimir()).toEqual({ procesada: false });
    expect(tickets).toHaveLength(2);
    expect(tickets[1]).toContain("*** COPIA ***");
    expect(tickets[1]).toContain("2 x Pollo con papas");
    expect(tickets[1]).toContain("* sin sal");
  });

  test("anulación parcial con copia en cola o en vuelo evita duplicados y respeta fallo o éxito de la copia", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });
    const { tickets, imprimir } = crearImpresora("mock-orden");

    const r1 = await prepararOriginalIncierta({
      cookieAna,
      clave: "copia-cola-parcial",
      lineas: [{ productoId: platoId, cantidad: 3 }],
    });
    await pedir(`/api/admin/pedidos/${r1.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    const a1 = await postAna(`/api/pedidos/${r1.pedidoId}/anular`, {
      clave: "copia-cola-parcial-anu",
      version: r1.version,
      lineas: [{ lineaId: r1.lineaDe(platoId), cantidad: 1 }],
    });
    expect(a1.status).toBe(200);

    await imprimir();
    expect(await imprimir()).toEqual({ procesada: false });
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toContain("*** COPIA ***");
    expect(tickets[0]).toContain("2 x Pollo con papas");

    const r2 = await prepararOriginalIncierta({
      cookieAna,
      clave: "copia-vuelo-fallo",
      version: a1.data.version,
      cuentaId: r1.cuentaId,
      lineas: [{ productoId: platoId, cantidad: 3 }],
    });
    await pedir(`/api/admin/pedidos/${r2.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    const res2Copia = await siguiente();
    expect(res2Copia.data.comanda.esCopia).toBe(true);

    const a2 = await postAna(`/api/pedidos/${r2.pedidoId}/anular`, {
      clave: "copia-vuelo-fallo-anu",
      version: r2.version,
      lineas: [{ lineaId: r2.lineaDe(platoId), cantidad: 1 }],
    });
    expect(a2.status).toBe(200);

    expect((await siguiente()).data.comanda).toBeNull();
    await reportar(res2Copia.data.comanda.id, "fallo", "Sin papel");

    await imprimir();
    expect(await imprimir()).toEqual({ procesada: false });
    expect(tickets).toHaveLength(2);
    expect(tickets[1]).toContain("*** COPIA ***");
    expect(tickets[1]).toContain("2 x Pollo con papas");

    const r3 = await prepararOriginalIncierta({
      cookieAna,
      clave: "copia-vuelo-impresa",
      version: a2.data.version,
      cuentaId: r1.cuentaId,
      lineas: [{ productoId: bebidaId, cantidad: 3 }],
    });
    await pedir(`/api/admin/pedidos/${r3.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    const res3Copia = await siguiente();
    expect(res3Copia.data.comanda.lineas[0].cantidad).toBe(3);

    await postAna(`/api/pedidos/${r3.pedidoId}/anular`, {
      clave: "copia-vuelo-impresa-anu",
      version: r3.version,
      lineas: [{ lineaId: r3.lineaDe(bebidaId), cantidad: 1 }],
    });

    await reportar(res3Copia.data.comanda.id, "impresa");

    await imprimir();
    expect(await imprimir()).toEqual({ procesada: false });
    expect(tickets).toHaveLength(3);
    expect(tickets[2]).toContain("ANULACIÓN");
    expect(tickets[2]).toContain("1 x Bebida 350 ml");
  });

  test("autorizar copia preserva anulaciones ya reservadas, impresas o inciertas y serializa carreras concurrentes", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const r1 = await prepararOriginalIncierta({
      cookieAna,
      clave: "copia-preserva",
      lineas: [
        { productoId: platoId, cantidad: 4 },
        { productoId: bebidaId, cantidad: 3 },
      ],
    });
    const lineaPlato = r1.lineaDe(platoId);
    const lineaBebida = r1.lineaDe(bebidaId);

    const a1 = await postAna(`/api/pedidos/${r1.pedidoId}/anular`, {
      clave: "copia-preserva-a1",
      version: r1.version,
      lineas: [{ lineaId: lineaPlato, cantidad: 1 }],
    });
    const a1Id = (await siguiente()).data.comanda.id as string;
    await reportar(a1Id, "impresa");

    const a2 = await postAna(`/api/pedidos/${r1.pedidoId}/anular`, {
      clave: "copia-preserva-a2",
      version: a1.data.version,
      lineas: [{ lineaId: lineaPlato, cantidad: 1 }],
    });
    const a2Id = (await siguiente()).data.comanda.id as string;
    await reportar(a2Id, "incierta", "Sin respuesta");

    const a3 = await postAna(`/api/pedidos/${r1.pedidoId}/anular`, {
      clave: "copia-preserva-a3",
      version: a2.data.version,
      lineas: [{ lineaId: lineaBebida, cantidad: 1 }],
    });
    const a3Id = (await siguiente()).data.comanda.id as string;

    const a4 = await postAna(`/api/pedidos/${r1.pedidoId}/anular`, {
      clave: "copia-preserva-a4",
      version: a3.data.version,
      lineas: [{ lineaId: lineaBebida, cantidad: 1 }],
    });
    expect(a4.status).toBe(200);

    const reimp = await pedir(`/api/admin/pedidos/${r1.pedidoId}/reimprimir`, {
      metodo: "POST",
      cookie: cookieAdmin,
    });
    expect(reimp.status).toBe(200);

    const filas = await db
      .select()
      .from(comandas)
      .where(eq(comandas.pedidoId, r1.pedidoId));
    const porId = new Map(filas.map((f) => [f.id, f]));
    expect(porId.get(r1.origId)!.estado).toBe("pendiente");
    expect(porId.get(a1Id)!.estado).toBe("impresa");
    expect(porId.get(a2Id)!.estado).toBe("incierta");
    expect(porId.get(a3Id)!.estado).toBe("reservada");
    const filaA4 = filas.find(
      (f) => f.anulacion && ![a1Id, a2Id, a3Id].includes(f.id),
    )!;
    expect(filaA4.estado).toBe("cancelada");

    const falloA3 = await reportar(a3Id, "fallo", "Sin papel");
    expect(falloA3.status).toBe(200);
    expect(falloA3.data.comanda.estado).toBe("cancelada");

    const resCopiaR1 = await siguiente();
    expect(resCopiaR1.data.comanda.lineas).toEqual([
      { nombre: "Pollo con papas", cantidad: 4, nota: null },
      { nombre: "Bebida 350 ml", cantidad: 1, nota: null },
    ]);
    await reportar(resCopiaR1.data.comanda.id, "impresa");

    const r2 = await prepararOriginalIncierta({
      cookieAna,
      clave: "copia-carrera",
      version: a4.data.version,
      cuentaId: r1.cuentaId,
      lineas: [{ productoId: platoId, cantidad: 2 }],
    });

    await postAna(`/api/pedidos/${r2.pedidoId}/anular`, {
      clave: "copia-carrera-anu",
      version: r2.version,
      lineas: [{ lineaId: r2.lineaDe(platoId), cantidad: 1 }],
    });

    const [resWorker, resAdmin] = await Promise.all([
      siguiente(),
      pedir(`/api/admin/pedidos/${r2.pedidoId}/reimprimir`, {
        metodo: "POST",
        cookie: cookieAdmin,
      }),
    ]);
    expect(resWorker.status).toBe(200);
    expect(resAdmin.status).toBe(200);

    const filasR2 = await db
      .select()
      .from(comandas)
      .where(eq(comandas.pedidoId, r2.pedidoId));
    const anuR2 = filasR2.find((f) => f.anulacion !== null)!;
    const tomada = resWorker.data.comanda as { id: string } | null;

    if (tomada?.id === anuR2.id) {
      expect(anuR2.estado).toBe("reservada");
      const rep = await reportar(anuR2.id, "impresa");
      expect(rep.status).toBe(200);
    } else {
      expect(anuR2.estado).toBe("cancelada");
    }
  });

  test("original con reserva vencida y anulación en espera se cancela al autorizar copia directa", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const r1 = await postAna(`/api/mesas/${mesa4Id}/pedidos`, {
      clave: "copia-lease",
      version: 0,
      cuentaId: null,
      lineas: [{ productoId: platoId, cantidad: 2 }],
    });
    const linea = (
      await pedir("/api/pedidos/pendientes", { cookie: cookieAna })
    ).data.pedidos[0].lineas[0].lineaId;

    await siguiente({ leaseSegundos: 10 });

    await postAna(`/api/pedidos/${r1.data.pedidoId}/anular`, {
      clave: "copia-lease-anu",
      version: r1.data.version,
      lineas: [{ lineaId: linea, cantidad: 1 }],
    });

    relojMs += 11_000;

    const reimp = await pedir(
      `/api/admin/pedidos/${r1.data.pedidoId}/reimprimir`,
      { metodo: "POST", cookie: cookieAdmin },
    );
    expect(reimp.status).toBe(200);

    const { tickets, imprimir } = crearImpresora("mock-lease");
    await imprimir();
    expect(await imprimir()).toEqual({ procesada: false });
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toContain("*** COPIA ***");
    expect(tickets[0]).toContain("1 x Pollo con papas");
    expect(tickets[0]).not.toContain("ANULACIÓN");
  });

  test("administración resuelve anulación incierta verificada en cocina sin reimprimir incluso en cuentas cerradas", async () => {
    const cookieAna = await loginPin("1111");
    const cookieAdmin = await loginAdmin();
    const postAna = (ruta: string, body: unknown) =>
      pedir(ruta, { metodo: "POST", cookie: cookieAna, body });

    const r1 = await postAna(`/api/mesas/${mesa4Id}/pedidos`, {
      clave: "verif-cerrada",
      version: 0,
      cuentaId: null,
      lineas: [{ productoId: platoId, cantidad: 2 }],
    });
    const linea = (
      await pedir("/api/pedidos/pendientes", { cookie: cookieAna })
    ).data.pedidos[0].lineas[0].lineaId;

    const origId = (await siguiente()).data.comanda.id as string;
    await reportar(origId, "impresa");

    const an1 = await postAna(`/api/pedidos/${r1.data.pedidoId}/anular`, {
      clave: "verif-cerrada-anu",
      version: r1.data.version,
      lineas: [{ lineaId: linea, cantidad: 1 }],
    });
    const anuId = (await siguiente({ leaseSegundos: 10 })).data.comanda
      .id as string;

    expect(
      (
        await pedir(`/api/admin/comandas/${anuId}/verificar`, {
          metodo: "POST",
          cookie: cookieAdmin,
        })
      ).status,
    ).toBe(409);

    expect(
      (
        await pedir(`/api/admin/comandas/${origId}/verificar`, {
          metodo: "POST",
          cookie: cookieAdmin,
        })
      ).status,
    ).toBe(409);

    const ent = await postAna(`/api/pedidos/${r1.data.pedidoId}/entregar`, {
      clave: "verif-cerrada-ent",
      version: an1.data.version,
    });
    const pago = await postAna(`/api/cuentas/${r1.data.cuentaId}/pagos`, {
      clave: "verif-cerrada-pago",
      version: ent.data.version,
      medio: "efectivo",
      importe: 6000,
    });
    expect(pago.status).toBe(201);

    // La alerta incierta no se oculta por antigüedad ni se reintenta automáticamente.
    relojMs += 30 * 24 * 60 * 60 * 1000;
    const cookieAnaNueva = await loginPin("1111");
    const cookieAdminNueva = await loginAdmin();

    expect((await siguiente()).data.comanda).toBeNull();

    const salonViejo = (await pedir("/api/mesas", { cookie: cookieAnaNueva }))
      .data;
    expect(salonViejo.alertasAnulacion).toHaveLength(1);
    expect(salonViejo.alertasAnulacion[0]).toMatchObject({
      id: anuId,
      estado: "incierta",
    });

    expect(
      (
        await pedir(`/api/admin/comandas/${anuId}/verificar`, {
          metodo: "POST",
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await pedir(`/api/admin/comandas/${anuId}/verificar`, {
          metodo: "POST",
          token: TOKEN_IMPRESION,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await pedir(`/api/admin/comandas/${anuId}/verificar`, {
          metodo: "POST",
          cookie: cookieAnaNueva,
        })
      ).status,
    ).toBe(403);

    const srv = app.listen({ hostname: "127.0.0.1", port: 0 });
    const puerto = srv.server!.port;
    const eventosWs: unknown[] = [];
    const ws = new WebSocket(`ws://127.0.0.1:${puerto}/ws`, {
      headers: {
        cookie: cookieAnaNueva,
        origin: `http://127.0.0.1:${puerto}`,
      },
    } as never);
    try {
      await new Promise<void>((resolve, reject) => {
        ws.addEventListener("open", () => resolve(), { once: true });
        ws.addEventListener("error", () => reject(new Error("WS error")), {
          once: true,
        });
      });
      const recibioSalon = new Promise<void>((resolve) => {
        ws.addEventListener("message", (ev) => {
          const msg = JSON.parse(String(ev.data));
          eventosWs.push(msg);
          if (msg?.tipo === "salon") resolve();
        });
      });

      const resVerif = await fetch(
        `http://127.0.0.1:${puerto}/api/admin/comandas/${anuId}/verificar`,
        {
          method: "POST",
          headers: {
            cookie: cookieAdminNueva,
            origin: `http://127.0.0.1:${puerto}`,
          },
        },
      );
      expect(resVerif.status).toBe(200);
      const bodyVerif = await resVerif.json();
      expect(bodyVerif.comanda).toMatchObject({
        id: anuId,
        estado: "impresa",
        ultimoError: null,
      });

      await Promise.race([
        recibioSalon,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("Sin evento WS salon")), 2000),
        ),
      ]);
      expect(eventosWs).toContainEqual({ tipo: "salon" });
    } finally {
      ws.close();
      await srv.stop(true);
    }

    const verif2 = await pedir(`/api/admin/comandas/${anuId}/verificar`, {
      metodo: "POST",
      cookie: cookieAdminNueva,
    });
    expect(verif2.status).toBe(200);
    expect(verif2.data.comanda.estado).toBe("impresa");

    const salonResuelto = (
      await pedir("/api/mesas", { cookie: cookieAnaNueva })
    ).data;
    expect(salonResuelto.alertasAnulacion).toHaveLength(0);

    expect((await siguiente()).data.comanda).toBeNull();
  });
});
