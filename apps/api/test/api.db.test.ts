import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import { eq } from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  configuracionImpresion,
  intentosAcceso,
  mesas,
  PIN_PEPPER_DEV,
  prefijoClavePin,
  productos,
  sesiones,
  usuarios,
} from "@mesa-pos/database";
import { sembrar } from "../../../packages/database/src/seed";
import { crearApp } from "../src/app";
import {
  crearLimitadorIntentosPg,
  crearSesion,
  hashToken,
  NOMBRE_COOKIE,
  revocarSesion,
  TTL_SESION_MS,
} from "../src/modulos/auth";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

let relojMs = Date.now();
let app: ReturnType<typeof crearApp>;
let mesa4Id: string;
let platoId: string;
let bebidaId: string;
let anaId: string;

function extraerCookie(res: Response): string {
  const cookies = res.headers.getSetCookie();
  const primera = cookies[0] ?? res.headers.get("set-cookie") ?? "";
  return primera.split(";")[0] ?? "";
}

async function pedir(
  ruta: string,
  opciones: {
    metodo?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    host: "localhost",
    ...opciones.headers,
  };
  if (opciones.cookie) headers.cookie = opciones.cookie;
  if (opciones.body !== undefined) headers["content-type"] = "application/json";

  const res = await app.handle(
    new Request(`http://localhost${ruta}`, {
      method: opciones.metodo ?? "GET",
      headers,
      body:
        opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
    }),
  );
  const data = await res.json();
  return { res, status: res.status, data };
}

async function loginPin(pin: string, ip = "10.0.0.1") {
  const r = await pedir("/api/auth/pin", {
    metodo: "POST",
    body: { pin },
    headers: { "x-forwarded-for": ip },
  });
  return { ...r, cookie: extraerCookie(r.res) };
}

async function loginAdmin(usuario = "admin", clave = "admin1234") {
  const r = await pedir("/api/auth/admin", {
    metodo: "POST",
    body: { usuario, clave },
  });
  return { ...r, cookie: extraerCookie(r.res) };
}

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  relojMs = Date.now();
  app = crearApp({
    db,
    ahora: () => new Date(relojMs),
    cookieSecure: false,
    confiarEnProxy: true,
  });

  await dbPruebas.limpiar();

  const [anaHash, adminHash] = await Promise.all([
    Bun.password.hash("1111"),
    Bun.password.hash("admin1234"),
  ]);

  const [uAna] = await db
    .insert(usuarios)
    .values([
      { nombre: "Ana", rol: "mesero", credencialHash: anaHash },
      {
        nombre: "Administración",
        rol: "administrador",
        usuario: "admin",
        credencialHash: adminHash,
      },
    ])
    .returning();
  anaId = uAna!.id;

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
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("API HTTP: autenticación, permisos y flujo completo", () => {
  test("login con PIN y admin emiten únicamente mesa_pos_sesion HttpOnly y salir la revoca y limpia", async () => {
    const malo = await loginPin("999999");
    expect(malo.status).toBe(401);

    const ana = await loginPin("1111");
    expect(ana.status).toBe(200);
    expect(ana.data.usuario).toMatchObject({ nombre: "Ana", rol: "mesero" });
    expect(ana.cookie.startsWith(`${NOMBRE_COOKIE}=`)).toBe(true);
    const setCookiesLogin = ana.res.headers.getSetCookie();
    expect(setCookiesLogin).toHaveLength(1);
    expect(setCookiesLogin[0]).toContain(`${NOMBRE_COOKIE}=`);
    expect(setCookiesLogin[0]).toContain("HttpOnly");
    expect(setCookiesLogin[0]).toContain("SameSite=Lax");
    expect(setCookiesLogin[0]).toContain("Path=/");
    expect(setCookiesLogin[0]).not.toContain("Secure");

    const yo = await pedir("/api/auth/yo", { cookie: ana.cookie });
    expect(yo.status).toBe(200);
    expect(yo.data.usuario.nombre).toBe("Ana");

    const salir = await pedir("/api/auth/salir", {
      metodo: "POST",
      cookie: ana.cookie,
    });
    expect(salir.status).toBe(200);
    const setCookiesSalir = salir.res.headers.getSetCookie();
    expect(setCookiesSalir).toHaveLength(1);
    expect(setCookiesSalir[0]).toContain(`${NOMBRE_COOKIE}=;`);
    expect(setCookiesSalir[0]).toContain("HttpOnly");
    expect(setCookiesSalir[0]).toContain("SameSite=Lax");
    expect(setCookiesSalir[0]).toContain("Max-Age=0");
    expect(setCookiesSalir[0]).not.toContain("Secure");

    const trasSalir = await pedir("/api/auth/yo", { cookie: ana.cookie });
    expect(trasSalir.status).toBe(401);

    const admin = await loginAdmin();
    expect(admin.status).toBe(200);
    expect(admin.data.usuario.rol).toBe("administrador");
    expect(admin.cookie.startsWith(`${NOMBRE_COOKIE}=`)).toBe(true);
    expect(admin.res.headers.getSetCookie()).toHaveLength(1);
  });

  test("sesión con mesa_pos_sesion funciona en HTTP y WS hasta expiración sin extender vigencia", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");

    try {
      const token = await crearSesion(db, anaId, new Date(relojMs));
      const cookieSesion = `${NOMBRE_COOKIE}=${encodeURIComponent(token)}`;
      const expiraOriginal = relojMs + TTL_SESION_MS;

      const yo = await pedir("/api/auth/yo", { cookie: cookieSesion });
      expect(yo.status).toBe(200);
      expect(yo.data.usuario).toMatchObject({ nombre: "Ana", rol: "mesero" });
      expect(yo.res.headers.getSetCookie()).toHaveLength(0);

      const [filaAntes] = await db
        .select({ expiraEn: sesiones.expiraEn })
        .from(sesiones)
        .where(eq(sesiones.tokenHash, hashToken(token)));
      expect(filaAntes?.expiraEn.getTime()).toBe(expiraOriginal);

      const mensajes: string[] = [];
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: cookieSesion,
          origin: `http://127.0.0.1:${port}`,
        },
      } as unknown as string[]);

      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = (e) => reject(e);
      });
      ws.onmessage = (ev) => mensajes.push(String(ev.data));

      const pedido = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
        metodo: "POST",
        cookie: cookieSesion,
        body: {
          clave: "sesion-ws-1",
          cuentaId: null,
          version: 0,
          lineas: [{ productoId: platoId, cantidad: 1 }],
        },
      });
      expect(pedido.status).toBe(201);
      await new Promise((r) => setTimeout(r, 80));
      expect(mensajes.some((m) => m.includes('"salon"'))).toBe(true);
      ws.close();

      relojMs = expiraOriginal - 1_000;
      const casiExpira = await pedir("/api/auth/yo", { cookie: cookieSesion });
      expect(casiExpira.status).toBe(200);
      expect(casiExpira.res.headers.getSetCookie()).toHaveLength(0);

      const [filaDespues] = await db
        .select({ expiraEn: sesiones.expiraEn })
        .from(sesiones)
        .where(eq(sesiones.tokenHash, hashToken(token)));
      expect(filaDespues?.expiraEn.getTime()).toBe(expiraOriginal);

      relojMs = expiraOriginal;
      const expiradaHttp = await pedir("/api/auth/yo", {
        cookie: cookieSesion,
      });
      expect(expiradaHttp.status).toBe(401);

      const expiradaWs = await fetch(`http://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: cookieSesion,
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      expect(expiradaWs.status).toBe(401);
    } finally {
      await servidor.stop();
    }
  });

  test("prioriza mesa_pos_sesion frente a cookies ajenas y rechaza valores vacíos, inválidos o malformados en HTTP y WS", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");

    try {
      const tokenAjenoAna = await crearSesion(db, anaId, new Date(relojMs));
      const cookieAjenaAna = `cookie_ajena=${encodeURIComponent(tokenAjenoAna)}`;
      const admin = await loginAdmin();

      expect(
        (await pedir("/api/auth/yo", { cookie: cookieAjenaAna })).status,
      ).toBe(401);
      const wsAjena = await fetch(`http://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: cookieAjenaAna,
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      expect(wsAjena.status).toBe(401);

      const ordenAjenaPrimero = await pedir("/api/auth/yo", {
        cookie: `${cookieAjenaAna}; ${admin.cookie}`,
      });
      expect(ordenAjenaPrimero.status).toBe(200);
      expect(ordenAjenaPrimero.data.usuario.rol).toBe("administrador");

      const ordenActualPrimero = await pedir("/api/auth/yo", {
        cookie: `${admin.cookie}; ${cookieAjenaAna}`,
      });
      expect(ordenActualPrimero.status).toBe(200);
      expect(ordenActualPrimero.data.usuario.rol).toBe("administrador");

      let cerradoAdmin = false;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: `${cookieAjenaAna}; ${admin.cookie}`,
          origin: `http://127.0.0.1:${port}`,
        },
      } as unknown as string[]);
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = (e) => reject(e);
      });
      ws.onclose = () => {
        cerradoAdmin = true;
      };

      const desactivarAna = await pedir(`/api/admin/meseros/${anaId}`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { activo: false },
      });
      expect(desactivarAna.status).toBe(200);
      await new Promise((r) => setTimeout(r, 80));
      expect(cerradoAdmin).toBe(false);
      ws.close();

      await pedir(`/api/admin/meseros/${anaId}`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { activo: true },
      });
      const tokenAjenoValido = await crearSesion(db, anaId, new Date(relojMs));
      const cookieAjenaValida = `cookie_ajena=${encodeURIComponent(tokenAjenoValido)}`;

      const casosBloqueados = [
        `${NOMBRE_COOKIE}=token-invalido`,
        `${NOMBRE_COOKIE}=`,
        `${NOMBRE_COOKIE}=%E0%A4%A`,
        `${cookieAjenaValida}; ${NOMBRE_COOKIE}=token-invalido`,
        `${NOMBRE_COOKIE}=token-invalido; ${cookieAjenaValida}`,
        `${cookieAjenaValida}; ${NOMBRE_COOKIE}=`,
        `${NOMBRE_COOKIE}=; ${cookieAjenaValida}`,
        `${cookieAjenaValida}; ${NOMBRE_COOKIE}=%E0%A4%A`,
        `${NOMBRE_COOKIE}=%E0%A4%A; ${cookieAjenaValida}`,
      ];
      for (const cookiePrueba of casosBloqueados) {
        const resHttp = await pedir("/api/auth/yo", {
          cookie: cookiePrueba,
        });
        expect(resHttp.status).toBe(401);

        const resWs = await fetch(`http://127.0.0.1:${port}/ws`, {
          headers: {
            cookie: cookiePrueba,
            connection: "Upgrade",
            upgrade: "websocket",
            "sec-websocket-version": "13",
            "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
          },
        });
        expect(resWs.status).toBe(401);
      }
    } finally {
      await servidor.stop();
    }
  });

  test("revocación, cierre de sesión y cambio de usuario invalidan la sesión previa en HTTP y WS", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");

    try {
      const tokenRevocar = await crearSesion(db, anaId, new Date(relojMs));
      const cookieRevocar = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenRevocar)}`;
      expect(
        (await pedir("/api/auth/yo", { cookie: cookieRevocar })).status,
      ).toBe(200);

      await revocarSesion(db, tokenRevocar, new Date(relojMs));
      expect(
        (await pedir("/api/auth/yo", { cookie: cookieRevocar })).status,
      ).toBe(401);
      const wsRevocada = await fetch(`http://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: cookieRevocar,
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      expect(wsRevocada.status).toBe(401);

      const ana = await loginPin("1111");
      expect(ana.status).toBe(200);
      expect(
        (await pedir("/api/auth/yo", { cookie: ana.cookie })).data.usuario
          .nombre,
      ).toBe("Ana");

      const cambioAdmin = await pedir("/api/auth/admin", {
        metodo: "POST",
        cookie: ana.cookie,
        body: { usuario: "admin", clave: "admin1234" },
      });
      expect(cambioAdmin.status).toBe(200);
      const cookiesCambio = cambioAdmin.res.headers.getSetCookie();
      expect(cookiesCambio).toHaveLength(1);
      expect(cookiesCambio[0]).toContain(`${NOMBRE_COOKIE}=`);

      expect((await pedir("/api/auth/yo", { cookie: ana.cookie })).status).toBe(
        401,
      );
      const wsAnaPrevia = await fetch(`http://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: ana.cookie,
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      expect(wsAnaPrevia.status).toBe(401);

      const cookieAdminNueva = extraerCookie(cambioAdmin.res);
      expect(
        (await pedir("/api/auth/yo", { cookie: cookieAdminNueva })).data.usuario
          .rol,
      ).toBe("administrador");

      const salirAdmin = await pedir("/api/auth/salir", {
        metodo: "POST",
        cookie: cookieAdminNueva,
      });
      expect(salirAdmin.status).toBe(200);
      const cookiesSalir = salirAdmin.res.headers.getSetCookie();
      expect(cookiesSalir).toHaveLength(1);
      expect(cookiesSalir[0]).toContain(`${NOMBRE_COOKIE}=;`);
      expect(cookiesSalir[0]).toContain("Max-Age=0");
      expect(
        (await pedir("/api/auth/yo", { cookie: cookieAdminNueva })).status,
      ).toBe(401);
      expect((await pedir("/api/auth/yo", { cookie: ana.cookie })).status).toBe(
        401,
      );

      for (const cookieInvalida of [
        undefined,
        `${NOMBRE_COOKIE}=`,
        `${NOMBRE_COOKIE}=%E0%A4%A`,
        "cookie_ajena=valor",
      ]) {
        const salirSinSesion = await pedir("/api/auth/salir", {
          metodo: "POST",
          cookie: cookieInvalida,
        });
        expect(salirSinSesion.status).toBe(200);
        const setCookies = salirSinSesion.res.headers.getSetCookie();
        expect(setCookies).toHaveLength(1);
        expect(setCookies[0]).toContain(`${NOMBRE_COOKIE}=;`);
        expect(setCookies[0]).toContain("Max-Age=0");
      }
    } finally {
      await servidor.stop();
    }
  });

  test("HTTPS detrás del proxy exige cookie Secure al entrar y salir aunque siga activo HTTP", async () => {
    for (const [ruta, body] of [
      ["/api/auth/pin", { pin: "1111" }],
      ["/api/auth/admin", { usuario: "admin", clave: "admin1234" }],
    ] as const) {
      const headers = {
        origin: "https://localhost",
        "x-forwarded-proto": "https",
      };
      const sesion = await pedir(ruta, { metodo: "POST", headers, body });
      expect(sesion.status).toBe(200);
      const cookiesLogin = sesion.res.headers.getSetCookie();
      expect(cookiesLogin).toHaveLength(1);
      expect(cookiesLogin[0]).toContain(`${NOMBRE_COOKIE}=`);
      expect(cookiesLogin[0]).toContain("Secure");

      const salir = await pedir("/api/auth/salir", {
        metodo: "POST",
        headers,
        cookie: extraerCookie(sesion.res),
      });
      const cookiesSalir = salir.res.headers.getSetCookie();
      expect(cookiesSalir).toHaveLength(1);
      expect(cookiesSalir[0]).toContain(`${NOMBRE_COOKIE}=;`);
      expect(cookiesSalir[0]).toContain("Max-Age=0");
      expect(cookiesSalir[0]).toContain("Secure");
    }
  });

  test("límite de intentos persistido en PostgreSQL sobrevive reinicios, resiste ráfagas concurrentes y limpia expirados", async () => {
    for (let i = 0; i < 5; i++) {
      const r = await loginPin("000000", "10.0.0.99");
      expect(r.status).toBe(401);
    }

    // Simula un reinicio completo de la instancia de API: el bloqueo en PostgreSQL se mantiene.
    app = crearApp({
      db,
      ahora: () => new Date(relojMs),
      cookieSecure: false,
      confiarEnProxy: true,
    });

    const bloqueado = await loginPin("1111", "10.0.0.99");
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.res.headers.get("retry-after")).toBe("5");

    // Con confiarEnProxy=true toma el último salto de X-Forwarded-For, impidiendo evasión anteponiendo IPs falsas.
    const spoofXff = await pedir("/api/auth/pin", {
      metodo: "POST",
      body: { pin: "1111" },
      headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.99" },
    });
    expect(spoofXff.status).toBe(429);

    relojMs += 5_000;
    const fallo6 = await loginPin("000000", "10.0.0.99");
    expect(fallo6.status).toBe(401);
    expect(fallo6.res.headers.get("retry-after")).toBe("10");

    relojMs += 10_000;
    const ok = await loginPin("1111", "10.0.0.99");
    expect(ok.status).toBe(200);

    const filasTrasExito = await db
      .select()
      .from(intentosAcceso)
      .where(eq(intentosAcceso.clave, "pin:10.0.0.99"));
    expect(filasTrasExito).toHaveLength(0);

    // Ráfaga concurrente desde la misma IP: solo 5 intentos evalúan credenciales, el resto recibe 429.
    const rafaga = await Promise.all(
      Array.from({ length: 8 }, () => loginPin("9999", "10.0.0.77")),
    );
    const estados401 = rafaga.filter((r) => r.status === 401);
    const estados429 = rafaga.filter((r) => r.status === 429);
    expect(estados401).toHaveLength(5);
    expect(estados429).toHaveLength(3);

    const [filaRafaga] = await db
      .select()
      .from(intentosAcceso)
      .where(eq(intentosAcceso.clave, "pin:10.0.0.77"));
    expect(filaRafaga?.fallos).toBe(5);

    // Concurrencia directa sobre el UPSERT atómico de PostgreSQL sin pérdidas de incrementos.
    const limitadorPg = crearLimitadorIntentosPg(db, {
      ventanaMs: 60_000,
      intervaloLimpiezaMs: 1_000_000,
    });
    await Promise.all(
      Array.from({ length: 10 }, () =>
        limitadorPg.registrarFallo("pin:concurrencia", relojMs),
      ),
    );
    const [filaConcurrencia] = await db
      .select()
      .from(intentosAcceso)
      .where(eq(intentosAcceso.clave, "pin:concurrencia"));
    expect(filaConcurrencia?.fallos).toBe(10);

    // Limpieza de registros expirados conserva bloqueos vigentes y borra registros vencidos.
    await limitadorPg.registrarFallo("pin:reciente", relojMs + 50_000);
    const eliminados = await limitadorPg.limpiarExpirados(relojMs + 60_000);
    expect(eliminados).toBeGreaterThanOrEqual(1);

    const restantes = await db.select().from(intentosAcceso);
    expect(restantes.some((r) => r.clave === "pin:reciente")).toBe(true);
    expect(restantes.some((r) => r.clave === "pin:10.0.0.77")).toBe(false);

    // Sin TRUST_PROXY (por defecto), ignora cabeceras X-Forwarded-For/CF-Connecting-IP/X-Real-IP falsificadas.
    const appSinProxy = crearApp({
      db,
      ahora: () => new Date(relojMs),
      cookieSecure: false,
    });
    for (let i = 0; i < 5; i++) {
      const r = await appSinProxy.handle(
        new Request("http://localhost/api/auth/pin", {
          method: "POST",
          headers: {
            host: "localhost",
            "content-type": "application/json",
            "x-forwarded-for": `198.51.100.${i + 1}`,
            "cf-connecting-ip": `203.0.113.${i + 1}`,
          },
          body: JSON.stringify({ pin: "000000" }),
        }),
      );
      expect(r.status).toBe(401);
    }
    const bloqueadoSinProxy = await appSinProxy.handle(
      new Request("http://localhost/api/auth/pin", {
        method: "POST",
        headers: {
          host: "localhost",
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.250",
        },
        body: JSON.stringify({ pin: "1111" }),
      }),
    );
    expect(bloqueadoSinProxy.status).toBe(429);

    // Si falla un intento dentro de la cola por clave, no deja rechazo sin gestionar ni bloquea el siguiente.
    let fallarUnaVez = true;
    const baseLim = crearLimitadorIntentosPg(db);
    const appConFallo = crearApp({
      db,
      ahora: () => new Date(relojMs),
      cookieSecure: false,
      confiarEnProxy: true,
      limitador: {
        segundosEspera(clave, ahoraMs) {
          if (fallarUnaVez) {
            fallarUnaVez = false;
            return Promise.reject(new Error("fallo transitorio"));
          }
          return baseLim.segundosEspera(clave, ahoraMs);
        },
        registrarFallo: (clave, ahoraMs) =>
          baseLim.registrarFallo(clave, ahoraMs),
        limpiar: (clave) => baseLim.limpiar(clave),
      },
    });
    const rFallo = await appConFallo.handle(
      new Request("http://localhost/api/auth/pin", {
        method: "POST",
        headers: {
          host: "localhost",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.88",
        },
        body: JSON.stringify({ pin: "1111" }),
      }),
    );
    expect(rFallo.status).toBe(500);

    const rSiguiente = await appConFallo.handle(
      new Request("http://localhost/api/auth/pin", {
        method: "POST",
        headers: {
          host: "localhost",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.88",
        },
        body: JSON.stringify({ pin: "1111" }),
      }),
    );
    expect(rSiguiente.status).toBe(200);
  });

  test("cambiar PIN revoca sesiones HTTP y desconecta WebSockets activos del mesero", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");

    try {
      const ana = await loginPin("1111", "10.0.0.61");
      expect(ana.status).toBe(200);
      const admin = await loginAdmin();

      let wsCerrado = false;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: ana.cookie,
          origin: `http://127.0.0.1:${port}`,
        },
      } as unknown as string[]);
      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = (e) => reject(e);
      });
      ws.onclose = () => {
        wsCerrado = true;
      };

      const cambio = await pedir(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "7391" },
      });
      expect(cambio.status).toBe(200);

      await new Promise((r) => setTimeout(r, 80));
      expect(wsCerrado).toBe(true);

      const sesionVieja = await pedir("/api/auth/yo", { cookie: ana.cookie });
      expect(sesionVieja.status).toBe(401);
    } finally {
      await servidor.stop();
    }
  });

  test("valida topes de entradas y rechaza rondas que superen int4 antes de persistir", async () => {
    const admin = await loginAdmin();
    const ana = await loginPin("1111", "10.0.0.62");

    const prodNombreLargo = await pedir("/api/admin/productos", {
      metodo: "POST",
      cookie: admin.cookie,
      body: {
        nombre: "P".repeat(LIMITES_CONTRATO.nombreProductoMax + 1),
        precio: 1000,
      },
    });
    expect(prodNombreLargo.status).toBe(400);

    const prodPrecioAlto = await pedir("/api/admin/productos", {
      metodo: "POST",
      cookie: admin.cookie,
      body: {
        nombre: "Excesivo",
        precio: LIMITES_CONTRATO.precioMax + 1,
      },
    });
    expect(prodPrecioAlto.status).toBe(400);

    const mesaAlta = await pedir("/api/admin/mesas", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { numero: LIMITES_CONTRATO.mesaNumeroMax + 1 },
    });
    expect(mesaAlta.status).toBe(400);

    const notaLarga = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: {
        clave: "nota-larga",
        cuentaId: null,
        version: 0,
        lineas: [
          {
            productoId: platoId,
            cantidad: 1,
            nota: "n".repeat(LIMITES_CONTRATO.notaMax + 1),
          },
        ],
      },
    });
    expect(notaLarga.status).toBe(400);

    const cantAlta = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: {
        clave: "cant-alta",
        cuentaId: null,
        version: 0,
        lineas: [
          { productoId: platoId, cantidad: LIMITES_CONTRATO.cantidadMax + 1 },
        ],
      },
    });
    expect(cantAlta.status).toBe(400);

    // Producto al precio máximo: 21 unidades superan importeMax (2_000_000_000 < int4 max) y se rechazan con 400.
    const prodCaro = await pedir("/api/admin/productos", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Banquete", precio: LIMITES_CONTRATO.precioMax },
    });
    expect(prodCaro.status).toBe(201);

    const superaInt4 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: {
        clave: "supera-int4",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: prodCaro.data.producto.id, cantidad: 21 }],
      },
    });
    expect(superaInt4.status).toBe(400);
    expect(superaInt4.data.codigo).toBe("DATOS_INVALIDOS");
  });

  test("sembrar exige PIN explícito válido y rechaza credenciales de desarrollo en producción sin romper desarrollo", async () => {
    await dbPruebas.limpiar();

    await expect(
      sembrar(db, { env: { NODE_ENV: "production" } }),
    ).rejects.toThrow("SEED_ADMIN_PASSWORD");
    await expect(
      sembrar(db, {
        env: {
          NODE_ENV: "production",
          SEED_ADMIN_PASSWORD: "admin1234",
          SEED_MESERO_PIN: "4829",
        },
      }),
    ).rejects.toThrow("desarrollo");

    await dbPruebas.limpiar();
    await expect(
      sembrar(db, {
        env: {
          NODE_ENV: "production",
          SEED_ADMIN_PASSWORD: "clave-prod-segura",
        },
      }),
    ).rejects.toThrow("SEED_MESERO_PIN");
    // Siembra atómica: si falta SEED_MESERO_PIN no deja administrador creado de un intento fallido.
    expect(await db.select().from(usuarios)).toHaveLength(0);

    await expect(
      sembrar(db, {
        env: {
          NODE_ENV: "production",
          SEED_ADMIN_PASSWORD: "clave-prod-segura",
          SEED_MESERO_PIN: "1111",
        },
      }),
    ).rejects.toThrow("desarrollo");
    expect(await db.select().from(usuarios)).toHaveLength(0);

    await expect(
      sembrar(db, {
        env: {
          NODE_ENV: "production",
          SEED_ADMIN_PASSWORD: "clave-prod-segura",
          SEED_MESERO_PIN: "12ab",
        },
      }),
    ).rejects.toThrow("4 dígitos");

    await expect(
      sembrar(db, {
        env: {
          NODE_ENV: "production",
          SEED_ADMIN_PASSWORD: "clave-prod-segura",
          SEED_MESERO_PIN: "4829",
        },
      }),
    ).rejects.toThrow("PIN_PEPPER");
    expect(await db.select().from(usuarios)).toHaveLength(0);

    const pepperProd = "pepper-prod-sembrar-0123456789";
    await sembrar(db, {
      env: {
        NODE_ENV: "production",
        SEED_ADMIN_PASSWORD: "clave-prod-segura",
        SEED_MESERO_PIN: "4829",
        PIN_PEPPER: pepperProd,
      },
    });

    expect(await db.select().from(mesas)).toHaveLength(0);
    expect(await db.select().from(productos)).toHaveLength(0);
    const [meseroSembrado] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.rol, "mesero"));
    expect(meseroSembrado?.pinIndice).toBe(
      calcularIndicePin("4829", pepperProd),
    );

    const appProd = crearApp({
      db,
      ahora: () => new Date(relojMs),
      cookieSecure: false,
      confiarEnProxy: true,
      pinPepper: pepperProd,
    });
    const ingresoMesero = await appProd.handle(
      new Request("http://localhost/api/auth/pin", {
        method: "POST",
        headers: {
          host: "localhost",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.51",
        },
        body: JSON.stringify({ pin: "4829" }),
      }),
    );
    expect(ingresoMesero.status).toBe(200);
    const ingresoAdmin = await loginAdmin("admin", "clave-prod-segura");
    expect(ingresoAdmin.status).toBe(200);

    // En reinicios posteriores sobre base ya sembrada no exige volver a definir secretos de seed.
    await expect(
      sembrar(db, { env: { NODE_ENV: "production" } }),
    ).resolves.toBeUndefined();

    // En desarrollo local mantiene los valores por defecto sin romper el flujo local.
    await dbPruebas.limpiar();
    await sembrar(db, { env: { NODE_ENV: "development" } });
    expect(await db.select().from(mesas)).not.toHaveLength(0);
    expect(await db.select().from(productos)).not.toHaveLength(0);
    expect((await loginPin("1111", "10.0.0.52")).status).toBe(200);
    expect((await loginAdmin("admin", "admin1234")).status).toBe(200);
  });

  test("reiniciar desarrollo conserva los cambios y no repone los datos de ejemplo borrados", async () => {
    await dbPruebas.limpiar();
    const env = {
      NODE_ENV: "development",
      SEED_IMPRESORA_HOST: "127.0.0.1",
      SEED_IMPRESORA_PUERTO: "9100",
    };
    await sembrar(db, { env });
    await db.delete(mesas);
    await db.delete(productos);
    await db
      .update(configuracionImpresion)
      .set({ activa: false, nombre: "Barra" });
    await sembrar(db, { env: { ...env, SEED_IMPRESORA_PUERTO: "9101" } });
    expect(await db.select().from(mesas)).toHaveLength(0);
    expect(await db.select().from(productos)).toHaveLength(0);
    expect(await db.select().from(usuarios)).toHaveLength(2);
    const [impresion] = await db.select().from(configuracionImpresion);
    expect(impresion).toMatchObject({
      activa: false,
      nombre: "Barra",
      puerto: 9101,
    });
  });

  test("protección CSRF rechaza escrituras con origen externo o cross-site", async () => {
    const ana = await loginPin("1111");

    const origenMalo = await pedir("/api/auth/salir", {
      metodo: "POST",
      cookie: ana.cookie,
      headers: { origin: "https://atacante.test" },
    });
    expect(origenMalo.status).toBe(403);
    expect(origenMalo.data.codigo).toBe("ORIGEN_INVALIDO");

    const crossSite = await pedir("/api/auth/salir", {
      metodo: "POST",
      cookie: ana.cookie,
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect(crossSite.status).toBe(403);

    const mismoOrigen = await pedir("/api/auth/salir", {
      metodo: "POST",
      cookie: ana.cookie,
      headers: { origin: "http://localhost" },
    });
    expect(mismoOrigen.status).toBe(200);
  });

  test("separación estricta de permisos entre mesero y administración", async () => {
    expect((await pedir("/api/mesas")).status).toBe(401);
    expect((await pedir("/api/ventas")).status).toBe(401);

    const ana = await loginPin("1111");
    const admin = await loginAdmin();

    expect((await pedir("/api/ventas", { cookie: ana.cookie })).status).toBe(
      403,
    );
    expect(
      (
        await pedir("/api/admin/productos", {
          metodo: "POST",
          cookie: ana.cookie,
          body: { nombre: "Postre", precio: 3000 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await pedir("/api/admin/mesas", {
          metodo: "POST",
          cookie: ana.cookie,
          body: { numero: 8 },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await pedir("/api/admin/meseros", {
          metodo: "POST",
          cookie: ana.cookie,
          body: { nombre: "Pedro", pin: "4444" },
        })
      ).status,
    ).toBe(403);

    const pedido = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: {
        clave: "perm-1",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: platoId, cantidad: 1 }],
      },
    });
    expect(pedido.status).toBe(201);

    const adminAnula = await pedir(
      `/api/pedidos/${pedido.data.pedidoId}/anular`,
      {
        metodo: "POST",
        cookie: admin.cookie,
        body: { clave: "admin-anula", version: 1 },
      },
    );
    expect(adminAnula.status).toBe(403);
  });

  test("cambiar PIN invalida el anterior y desactivar un mesero revoca su sesión activa", async () => {
    const ana = await loginPin("1111");
    const admin = await loginAdmin();

    const cambio = await pedir(`/api/admin/meseros/${anaId}/pin`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { pin: "3333" },
    });
    expect(cambio.status).toBe(200);

    expect((await loginPin("1111", "10.0.0.2")).status).toBe(401);
    expect((await loginPin("3333", "10.0.0.3")).status).toBe(200);

    expect((await loginPin("333333", "10.0.0.4")).status).toBe(401);
    expect(
      (
        await pedir("/api/admin/meseros", {
          metodo: "POST",
          cookie: admin.cookie,
          body: { nombre: "Largo", pin: "123456" },
        })
      ).status,
    ).toBe(400);

    const dup = await pedir("/api/admin/meseros", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Clon", pin: "3333" },
    });
    expect(dup.status).toBe(409);
    expect(dup.data.codigo).toBe("PIN_DUPLICADO");

    const desactivar = await pedir(`/api/admin/meseros/${anaId}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { activo: false },
    });
    expect(desactivar.status).toBe(200);

    expect((await pedir("/api/mesas", { cookie: ana.cookie })).status).toBe(
      401,
    );
    expect((await loginPin("333333", "10.0.0.4")).status).toBe(401);
  });

  test("flujo Mesa 4 por HTTP: pedidos, bloqueo al desactivar mesa ocupada, cobro y ventas por fecha", async () => {
    const ana = await loginPin("1111");
    const admin = await loginAdmin();

    const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: {
        clave: "http-r1",
        cuentaId: null,
        version: 0,
        lineas: [
          { productoId: platoId, cantidad: 2, nota: "Uno sin cebolla" },
          { productoId: bebidaId, cantidad: 1 },
        ],
      },
    });
    expect(r1.status).toBe(201);

    const salon = await pedir("/api/mesas", { cookie: admin.cookie });
    expect(salon.data.mesas[0]).toMatchObject({
      numero: 4,
      estado: "por_entregar",
      pendientes: 1,
      total: 13500,
    });

    const desactBloqueada = await pedir(`/api/admin/mesas/${mesa4Id}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { activa: false },
    });
    expect(desactBloqueada.status).toBe(409);
    expect(desactBloqueada.data.codigo).toBe("MESA_CON_CUENTA_ABIERTA");

    const ent1 = await pedir(`/api/pedidos/${r1.data.pedidoId}/entregar`, {
      metodo: "POST",
      cookie: admin.cookie,
      body: { clave: "http-ent1", version: r1.data.version },
    });
    expect(ent1.status).toBe(200);

    const r2 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: {
        clave: "http-r2",
        cuentaId: r1.data.cuentaId,
        version: ent1.data.version,
        lineas: [{ productoId: bebidaId, cantidad: 1 }],
      },
    });
    expect(r2.status).toBe(201);

    const ent2 = await pedir(`/api/pedidos/${r2.data.pedidoId}/entregar`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: { clave: "http-ent2", version: r2.data.version },
    });
    expect(ent2.status).toBe(200);

    const cobro = await pedir(`/api/cuentas/${r1.data.cuentaId}/pagos`, {
      metodo: "POST",
      cookie: admin.cookie,
      body: {
        clave: "http-pago",
        version: ent2.data.version,
        medio: "transferencia",
        importe: 15000,
      },
    });
    expect(cobro.status).toBe(201);

    const desactOk = await pedir(`/api/admin/mesas/${mesa4Id}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { activa: false },
    });
    expect(desactOk.status).toBe(200);

    const salonTras = await pedir("/api/mesas", { cookie: ana.cookie });
    expect(salonTras.data.mesas).toHaveLength(0);

    const ventasHoy = await pedir("/api/ventas", { cookie: admin.cookie });
    expect(ventasHoy.status).toBe(200);
    expect(ventasHoy.data.total).toBe(15000);
    expect(ventasHoy.data.porMedio).toEqual({
      efectivo: 0,
      debito: 0,
      transferencia: 15000,
    });
    expect(ventasHoy.data.pagos[0]).toMatchObject({
      mesaNumero: 4,
      importe: 15000,
      medio: "transferencia",
      responsable: { nombre: "Administración" },
    });

    const ventasVacio = await pedir("/api/ventas?fecha=2020-01-01", {
      cookie: admin.cookie,
    });
    expect(ventasVacio.status).toBe(200);
    expect(ventasVacio.data.total).toBe(0);
    expect(ventasVacio.data.pagos).toHaveLength(0);

    const badId = await pedir("/api/cuentas/no-es-uuid", {
      cookie: admin.cookie,
    });
    expect(badId.status).toBe(400);
    expect(badId.data.codigo).toBe("ID_INVALIDO");
  });

  test("WebSocket autenticado notifica cambios de salón y cierra conexión al desactivar usuario", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");

    try {
      const ana = await loginPin("1111");
      const admin = await loginAdmin();

      const sinAuth = await fetch(`http://127.0.0.1:${port}/ws`, {
        headers: {
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      expect(sinAuth.status).toBe(401);

      const mensajes: string[] = [];
      let cerrado = false;
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: ana.cookie,
          origin: `http://127.0.0.1:${port}`,
        },
      } as unknown as string[]);

      await new Promise<void>((resolve, reject) => {
        ws.onopen = () => resolve();
        ws.onerror = (e) => reject(e);
      });
      ws.onmessage = (ev) => mensajes.push(String(ev.data));
      ws.onclose = () => {
        cerrado = true;
      };

      const r1 = await fetch(
        `http://127.0.0.1:${port}/api/mesas/${mesa4Id}/pedidos`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: admin.cookie,
            origin: `http://127.0.0.1:${port}`,
          },
          body: JSON.stringify({
            clave: "ws-op-1",
            cuentaId: null,
            version: 0,
            lineas: [{ productoId: platoId, cantidad: 1 }],
          }),
        },
      );
      expect(r1.status).toBe(201);

      await new Promise((r) => setTimeout(r, 80));
      expect(mensajes.some((m) => m.includes('"salon"'))).toBe(true);

      const desact = await fetch(
        `http://127.0.0.1:${port}/api/admin/meseros/${anaId}`,
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            cookie: admin.cookie,
            origin: `http://127.0.0.1:${port}`,
          },
          body: JSON.stringify({ activo: false }),
        },
      );
      expect(desact.status).toBe(200);

      await new Promise((r) => setTimeout(r, 80));
      expect(cerrado).toBe(true);
    } finally {
      await servidor.stop();
    }
  });

  test("configuración pública devuelve nombre por defecto y solo administración puede editarlo", async () => {
    const zonaEsperada = process.env.TZ_LOCAL || "America/Santiago";
    const inicial = await pedir("/api/configuracion");
    expect(inicial.status).toBe(200);
    expect(inicial.data).toEqual({
      nombreRestaurante: "Restaurante",
      zonaHoraria: zonaEsperada,
    });

    const ana = await loginPin("1111");
    const admin = await loginAdmin();

    const meseroIntenta = await pedir("/api/admin/configuracion", {
      metodo: "PATCH",
      cookie: ana.cookie,
      body: { nombreRestaurante: "No permitido" },
    });
    expect(meseroIntenta.status).toBe(403);

    const vacio = await pedir("/api/admin/configuracion", {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { nombreRestaurante: "   " },
    });
    expect(vacio.status).toBe(400);

    const actualizado = await pedir("/api/admin/configuracion", {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { nombreRestaurante: "  El Buen Sabor  " },
    });
    expect(actualizado.status).toBe(200);
    expect(actualizado.data.configuracion).toEqual({
      nombreRestaurante: "El Buen Sabor",
      zonaHoraria: zonaEsperada,
    });

    const publico = await pedir("/api/configuracion");
    expect(publico.status).toBe(200);
    expect(publico.data).toEqual({
      nombreRestaurante: "El Buen Sabor",
      zonaHoraria: zonaEsperada,
    });
  });

  test("administración puede renombrar mesas (incluso ocupadas) y meseros", async () => {
    const ana = await loginPin("1111");
    const admin = await loginAdmin();

    expect(
      (
        await pedir(`/api/admin/mesas/${mesa4Id}`, {
          metodo: "PATCH",
          cookie: ana.cookie,
          body: { nombre: "Terraza" },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await pedir(`/api/admin/meseros/${anaId}`, {
          metodo: "PATCH",
          cookie: ana.cookie,
          body: { nombre: "Anita" },
        })
      ).status,
    ).toBe(403);

    const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: ana.cookie,
      body: {
        clave: "ren-1",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: platoId, cantidad: 1 }],
      },
    });
    expect(r1.status).toBe(201);

    const renMesa = await pedir(`/api/admin/mesas/${mesa4Id}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { nombre: "Terraza 1" },
    });
    expect(renMesa.status).toBe(200);
    expect(renMesa.data.mesa.nombre).toBe("Terraza 1");

    const salon = await pedir("/api/mesas", { cookie: ana.cookie });
    expect(salon.data.mesas[0].nombre).toBe("Terraza 1");

    const limpiarMesa = await pedir(`/api/admin/mesas/${mesa4Id}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { nombre: "   " },
    });
    expect(limpiarMesa.status).toBe(200);
    expect(limpiarMesa.data.mesa.nombre).toBeNull();

    const renMesero = await pedir(`/api/admin/meseros/${anaId}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { nombre: "Ana María" },
    });
    expect(renMesero.status).toBe(200);
    expect(renMesero.data.mesero.nombre).toBe("Ana María");

    const yo = await pedir("/api/auth/yo", { cookie: ana.cookie });
    expect(yo.status).toBe(200);
    expect(yo.data.usuario.nombre).toBe("Ana María");
  });

  test("respuestas JSON respetan contratos compartidos, conservan creadoEn ISO y no filtran secretos", async () => {
    const admin = await loginAdmin();
    const isoRe = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

    const prodCreado = await pedir("/api/admin/productos", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Jugo natural", precio: 2500 },
    });
    expect(prodCreado.status).toBe(201);
    expect(Object.keys(prodCreado.data.producto).sort()).toEqual([
      "activo",
      "creadoEn",
      "id",
      "nombre",
      "precio",
    ]);
    expect(prodCreado.data.producto.creadoEn).toMatch(isoRe);

    const prodEditado = await pedir(
      `/api/admin/productos/${prodCreado.data.producto.id}`,
      {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { precio: 2700 },
      },
    );
    expect(prodEditado.status).toBe(200);
    expect(Object.keys(prodEditado.data.producto).sort()).toEqual([
      "activo",
      "creadoEn",
      "id",
      "nombre",
      "precio",
    ]);
    expect(prodEditado.data.producto.creadoEn).toMatch(isoRe);

    const prodsSalon = await pedir("/api/productos", { cookie: admin.cookie });
    expect(prodsSalon.status).toBe(200);
    expect(prodsSalon.data.productos.length).toBeGreaterThan(0);
    for (const p of prodsSalon.data.productos) {
      expect(Object.keys(p).sort()).toEqual([
        "activo",
        "creadoEn",
        "id",
        "nombre",
        "precio",
      ]);
      expect(p.creadoEn).toMatch(isoRe);
    }

    const prodsAdmin = await pedir("/api/admin/productos", {
      cookie: admin.cookie,
    });
    expect(prodsAdmin.status).toBe(200);
    expect(prodsAdmin.data.productos.length).toBeGreaterThan(0);
    for (const p of prodsAdmin.data.productos) {
      expect(Object.keys(p).sort()).toEqual([
        "activo",
        "creadoEn",
        "id",
        "nombre",
        "precio",
      ]);
      expect(p.creadoEn).toMatch(isoRe);
    }

    const mesaCreada = await pedir("/api/admin/mesas", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { numero: 9, nombre: "Barra" },
    });
    expect(mesaCreada.status).toBe(201);
    expect(Object.keys(mesaCreada.data.mesa).sort()).toEqual([
      "activa",
      "creadoEn",
      "id",
      "nombre",
      "numero",
      "tieneCuentaAbierta",
    ]);
    expect(mesaCreada.data.mesa.tieneCuentaAbierta).toBe(false);
    expect(mesaCreada.data.mesa.creadoEn).toMatch(isoRe);

    const r1 = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
      metodo: "POST",
      cookie: admin.cookie,
      body: {
        clave: "dto-mesa-ocupada",
        cuentaId: null,
        version: 0,
        lineas: [{ productoId: platoId, cantidad: 1 }],
      },
    });
    expect(r1.status).toBe(201);

    const mesasAdmin = await pedir("/api/admin/mesas", {
      cookie: admin.cookie,
    });
    expect(mesasAdmin.status).toBe(200);
    expect(mesasAdmin.data.mesas.length).toBeGreaterThanOrEqual(2);
    for (const m of mesasAdmin.data.mesas) {
      expect(Object.keys(m).sort()).toEqual([
        "activa",
        "creadoEn",
        "id",
        "nombre",
        "numero",
        "tieneCuentaAbierta",
      ]);
      expect(m.creadoEn).toMatch(isoRe);
    }

    const mesaEditada = await pedir(`/api/admin/mesas/${mesa4Id}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { nombre: "Ventana" },
    });
    expect(mesaEditada.status).toBe(200);
    expect(Object.keys(mesaEditada.data.mesa).sort()).toEqual([
      "activa",
      "creadoEn",
      "id",
      "nombre",
      "numero",
      "tieneCuentaAbierta",
    ]);
    expect(mesaEditada.data.mesa.tieneCuentaAbierta).toBe(true);
    expect(mesaEditada.data.mesa.creadoEn).toMatch(isoRe);

    const meseroCreado = await pedir("/api/admin/meseros", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Carla", pin: "2222" },
    });
    expect(meseroCreado.status).toBe(201);
    expect(Object.keys(meseroCreado.data.mesero).sort()).toEqual([
      "activo",
      "creadoEn",
      "id",
      "nombre",
    ]);
    expect(meseroCreado.data.mesero.creadoEn).toMatch(isoRe);

    const meserosLista = await pedir("/api/admin/meseros", {
      cookie: admin.cookie,
    });
    expect(meserosLista.status).toBe(200);
    for (const m of meserosLista.data.meseros) {
      expect(Object.keys(m).sort()).toEqual([
        "activo",
        "creadoEn",
        "id",
        "nombre",
      ]);
      expect(m.creadoEn).toMatch(isoRe);
    }

    const pinCambiado = await pedir(
      `/api/admin/meseros/${meseroCreado.data.mesero.id}/pin`,
      {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "5555" },
      },
    );
    expect(pinCambiado.status).toBe(200);
    expect(Object.keys(pinCambiado.data.mesero).sort()).toEqual([
      "activo",
      "creadoEn",
      "id",
      "nombre",
    ]);
    expect(pinCambiado.data.mesero.creadoEn).toMatch(isoRe);

    const meseroEditado = await pedir(
      `/api/admin/meseros/${meseroCreado.data.mesero.id}`,
      {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { nombre: "Carla Díaz" },
      },
    );
    expect(meseroEditado.status).toBe(200);
    expect(Object.keys(meseroEditado.data.mesero).sort()).toEqual([
      "activo",
      "creadoEn",
      "id",
      "nombre",
    ]);
    expect(meseroEditado.data.mesero.creadoEn).toMatch(isoRe);

    const precioInvalido = await pedir("/api/admin/productos", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Gratis", precio: 0 },
    });
    expect(precioInvalido.status).toBe(400);
    expect(precioInvalido.data.codigo).toBe("DATOS_INVALIDOS");

    const medioInvalido = await pedir(
      `/api/cuentas/${r1.data.cuentaId}/pagos`,
      {
        metodo: "POST",
        cookie: admin.cookie,
        body: {
          clave: "medio-bad",
          version: 1,
          medio: "cheque",
          importe: 6000,
        },
      },
    );
    expect(medioInvalido.status).toBe(400);
    expect(medioInvalido.data.codigo).toBe("DATOS_INVALIDOS");
  });

  test("sirve SPA estática con fallback, respeta 404 en /api y bloquea path traversal", async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, rmSync } = await import(
      "node:fs"
    );
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");

    const dir = mkdtempSync(path.join(tmpdir(), "mesa-pos-web-dist-"));
    try {
      mkdirSync(path.join(dir, "assets"), { recursive: true });
      writeFileSync(
        path.join(dir, "index.html"),
        "<!doctype html><h1>SPA</h1>",
      );
      writeFileSync(
        path.join(dir, "sw.js"),
        "self.addEventListener('fetch', () => {});",
      );
      writeFileSync(path.join(dir, "manifest.webmanifest"), '{"name":"Test"}');
      writeFileSync(path.join(dir, "assets", "app.js"), "console.log(1);");
      writeFileSync(
        path.join(dir, "assets", "app.js.gz"),
        Bun.gzipSync("console.log(1);"),
      );

      const appConWeb = crearApp({
        db,
        cookieSecure: false,
        webDistDir: dir,
      });

      const rootRes = await appConWeb.handle(new Request("http://localhost/"));
      expect(rootRes.status).toBe(200);
      expect(await rootRes.text()).toContain("<h1>SPA</h1>");
      expect(rootRes.headers.get("cache-control")).toBe("no-cache");

      const swRes = await appConWeb.handle(
        new Request("http://localhost/sw.js"),
      );
      expect(swRes.status).toBe(200);
      expect(swRes.headers.get("cache-control")).toBe("no-cache");

      const manifestRes = await appConWeb.handle(
        new Request("http://localhost/manifest.webmanifest"),
      );
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.headers.get("cache-control")).toBe("no-cache");

      const meseroRes = await appConWeb.handle(
        new Request("http://localhost/mesero"),
      );
      expect(meseroRes.status).toBe(200);
      expect(await meseroRes.text()).toContain("<h1>SPA</h1>");

      const assetRes = await appConWeb.handle(
        new Request("http://localhost/assets/app.js"),
      );
      expect(assetRes.status).toBe(200);
      expect(assetRes.headers.get("cache-control")).toContain("immutable");
      expect(assetRes.headers.get("vary")).toBe("Accept-Encoding");
      expect(assetRes.headers.get("content-encoding")).toBeNull();

      const assetGzipRes = await appConWeb.handle(
        new Request("http://localhost/assets/app.js", {
          headers: { "accept-encoding": "gzip, br" },
        }),
      );
      expect(assetGzipRes.status).toBe(200);
      expect(assetGzipRes.headers.get("cache-control")).toContain("immutable");
      expect(assetGzipRes.headers.get("content-encoding")).toBe("gzip");
      expect(assetGzipRes.headers.get("vary")).toBe("Accept-Encoding");
      const descomprimido = new TextDecoder().decode(
        Bun.gunzipSync(new Uint8Array(await assetGzipRes.arrayBuffer())),
      );
      expect(descomprimido).toBe("console.log(1);");

      const missingAsset = await appConWeb.handle(
        new Request("http://localhost/assets/no-existe.js"),
      );
      expect(missingAsset.status).toBe(404);

      const api404 = await appConWeb.handle(
        new Request("http://localhost/api/ruta-inexistente"),
      );
      expect(api404.status).toBe(404);
      expect((await api404.json()).codigo).toBe("NO_ENCONTRADO");

      const traversal = await appConWeb.handle(
        new Request("http://localhost/..%2Fpackage.json"),
      );
      expect(traversal.status).toBe(200);
      expect(await traversal.text()).toContain("<h1>SPA</h1>");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("PIN de mesero inactivo queda reservado al reactivar, operaciones concurrentes no colisionan y límite de nombre aplica al crear", async () => {
    const admin = await loginAdmin();

    const nombreLargo = await pedir("/api/admin/meseros", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "a".repeat(41), pin: "4444" },
    });
    expect(nombreLargo.status).toBe(400);

    const desactivarAna = await pedir(`/api/admin/meseros/${anaId}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { activo: false },
    });
    expect(desactivarAna.status).toBe(200);

    const crearConPinAna = await pedir("/api/admin/meseros", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Luis", pin: "1111" },
    });
    expect(crearConPinAna.status).toBe(409);
    expect(crearConPinAna.data.codigo).toBe("PIN_DUPLICADO");

    const luis = await pedir("/api/admin/meseros", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Luis", pin: "2222" },
    });
    expect(luis.status).toBe(201);

    const robarPinAna = await pedir(
      `/api/admin/meseros/${luis.data.mesero.id}/pin`,
      {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "1111" },
      },
    );
    expect(robarPinAna.status).toBe(409);
    expect(robarPinAna.data.codigo).toBe("PIN_DUPLICADO");

    const reactivarAna = await pedir(`/api/admin/meseros/${anaId}`, {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { activo: true },
    });
    expect(reactivarAna.status).toBe(200);

    const loginAna = await loginPin("1111", "10.0.0.10");
    expect(loginAna.status).toBe(200);
    expect(loginAna.data.usuario.id).toBe(anaId);
    expect(loginAna.data.usuario.nombre).toBe("Ana");

    const creacionesConcurrentes = await Promise.all([
      pedir("/api/admin/meseros", {
        metodo: "POST",
        cookie: admin.cookie,
        body: { nombre: "Concurrente A", pin: "5555" },
      }),
      pedir("/api/admin/meseros", {
        metodo: "POST",
        cookie: admin.cookie,
        body: { nombre: "Concurrente B", pin: "5555" },
      }),
    ]);
    const estadosCrear = creacionesConcurrentes
      .map((r) => r.status)
      .sort((a, b) => a - b);
    expect(estadosCrear).toEqual([201, 409]);

    const cambiosConcurrentes = await Promise.all([
      pedir(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "6666" },
      }),
      pedir(`/api/admin/meseros/${luis.data.mesero.id}/pin`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "6666" },
      }),
    ]);
    const estadosCambiar = cambiosConcurrentes
      .map((r) => r.status)
      .sort((a, b) => a - b);
    expect(estadosCambiar).toEqual([200, 409]);
  });

  test("índice HMAC de PIN soporta migración progresiva, rotación/pérdida de clave, inactivos y exige Argon2id", async () => {
    // Ana fue creada en beforeEach sin pinIndice (simula usuario legado antes de la migración).
    const [anaAntes] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.id, anaId));
    expect(anaAntes?.pinIndice).toBeNull();

    // Al ingresar, Ana migra progresivamente y recibe su pin_indice con la clave actual.
    const ingresoLegado = await loginPin("1111", "10.0.0.21");
    expect(ingresoLegado.status).toBe(200);

    const [anaMigrada] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.id, anaId));
    expect(anaMigrada?.pinIndice).toBe(
      calcularIndicePin("1111", PIN_PEPPER_DEV),
    );

    // Un mesero inactivo legado (pin_indice NULL) sigue reservando su PIN y no puede ingresar.
    const inactivoHash = await Bun.password.hash("3333");
    await db.insert(usuarios).values({
      nombre: "Inactivo Legado",
      rol: "mesero",
      credencialHash: inactivoHash,
      activo: false,
    });
    expect((await loginPin("3333", "10.0.0.22")).status).toBe(401);

    const admin = await loginAdmin();
    const dupInactivo = await pedir("/api/admin/meseros", {
      metodo: "POST",
      cookie: admin.cookie,
      body: { nombre: "Otro", pin: "3333" },
    });
    expect(dupInactivo.status).toBe(409);
    expect(dupInactivo.data.codigo).toBe("PIN_DUPLICADO");

    // Rotación o pérdida de PIN_PEPPER: la instancia con clave nueva no bloquea a los meseros y reindexa al ingresar.
    const nuevaClave = "clave-rotada-produccion-abcdef0123456789";
    const appRotada = crearApp({
      db,
      ahora: () => new Date(relojMs),
      cookieSecure: false,
      confiarEnProxy: true,
      pinPepper: nuevaClave,
    });
    const resRotado = await appRotada.handle(
      new Request("http://localhost/api/auth/pin", {
        method: "POST",
        headers: {
          host: "localhost",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.23",
        },
        body: JSON.stringify({ pin: "1111" }),
      }),
    );
    expect(resRotado.status).toBe(200);

    const [anaRotada] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.id, anaId));
    expect(anaRotada?.pinIndice).toBe(calcularIndicePin("1111", nuevaClave));
    expect(
      anaRotada?.pinIndice?.startsWith(`${prefijoClavePin(nuevaClave)}:`),
    ).toBe(true);

    // Argon2id nunca se omite: aunque pin_indice coincida, un hash que no corresponde rechaza el ingreso.
    const hashDistinto = await Bun.password.hash("8888");
    await db
      .update(usuarios)
      .set({ credencialHash: hashDistinto })
      .where(eq(usuarios.id, anaId));

    const resHashInvalido = await appRotada.handle(
      new Request("http://localhost/api/auth/pin", {
        method: "POST",
        headers: {
          host: "localhost",
          "content-type": "application/json",
          "x-forwarded-for": "10.0.0.24",
        },
        body: JSON.stringify({ pin: "1111" }),
      }),
    );
    expect(resHashInvalido.status).toBe(401);

    // Seed en desarrollo indexa al mesero inicial automáticamente y en producción exige un PIN_PEPPER válido.
    await dbPruebas.limpiar();
    await expect(
      sembrar(db, {
        env: {
          NODE_ENV: "production",
          SEED_ADMIN_PASSWORD: "clave-prod-segura",
          SEED_MESERO_PIN: "4829",
          PIN_PEPPER: PIN_PEPPER_DEV,
        },
      }),
    ).rejects.toThrow("desarrollo");

    await sembrar(db, {
      env: {
        NODE_ENV: "production",
        SEED_ADMIN_PASSWORD: "clave-prod-segura",
        SEED_MESERO_PIN: "4829",
        PIN_PEPPER: nuevaClave,
      },
    });
    const [meseroProd] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.rol, "mesero"));
    expect(meseroProd?.pinIndice).toBe(calcularIndicePin("4829", nuevaClave));

    await dbPruebas.limpiar();
    await sembrar(db, { env: { NODE_ENV: "development" } });
    const [meseroDev] = await db
      .select({ pinIndice: usuarios.pinIndice })
      .from(usuarios)
      .where(eq(usuarios.rol, "mesero"));
    expect(meseroDev?.pinIndice).toBe(
      calcularIndicePin("1111", PIN_PEPPER_DEV),
    );
  });

  test("WebSocket /ws consulta la sesión una sola vez al conectar y mantiene revocación y tiempo real", async () => {
    let consultasSesiones = 0;
    const selectOriginal = db.select.bind(db);
    db.select = ((...args: Parameters<typeof db.select>) => {
      const builder = selectOriginal(...args);
      const fromOriginal = builder.from.bind(builder);
      builder.from = ((tabla: unknown) => {
        if (tabla === sesiones) consultasSesiones++;
        return fromOriginal(tabla as Parameters<typeof fromOriginal>[0]);
      }) as typeof builder.from;
      return builder;
    }) as typeof db.select;

    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");
    let ws: WebSocket | null = null;

    try {
      const token = await crearSesion(db, anaId, new Date(relojMs));
      const cookieSesion = `${NOMBRE_COOKIE}=${encodeURIComponent(token)}`;
      consultasSesiones = 0;

      let cerrado = false;
      ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: cookieSesion,
          origin: `http://127.0.0.1:${port}`,
        },
      } as unknown as string[]);

      await new Promise<void>((resolve, reject) => {
        ws!.onopen = () => resolve();
        ws!.onerror = (e) => reject(e);
      });
      ws.onclose = () => {
        cerrado = true;
      };

      expect(consultasSesiones).toBe(1);

      const admin = await loginAdmin();
      const cambio = await pedir(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "7391" },
      });
      expect(cambio.status).toBe(200);

      await new Promise((r) => setTimeout(r, 80));
      expect(cerrado).toBe(true);
    } finally {
      ws?.close();
      db.select = selectOriginal;
      await servidor.stop();
    }
  });

  test("sin TRUST_PROXY usa la IP real del socket y bloquea evasión con cabeceras falsas en /api/auth/admin", async () => {
    const appSinProxy = crearApp({
      db,
      ahora: () => new Date(relojMs),
      cookieSecure: false,
    });
    const servidor = appSinProxy.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba HTTP");

    try {
      for (let i = 0; i < 5; i++) {
        const res = await fetch(`http://127.0.0.1:${port}/api/auth/admin`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-forwarded-for": `198.51.100.${i + 1}`,
            "cf-connecting-ip": `203.0.113.${i + 1}`,
            "x-real-ip": `192.0.2.${i + 1}`,
          },
          body: JSON.stringify({ usuario: "admin", clave: "incorrecta" }),
        });
        expect(res.status).toBe(401);
      }

      const bloqueado = await fetch(`http://127.0.0.1:${port}/api/auth/admin`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "198.51.100.250",
        },
        body: JSON.stringify({ usuario: "admin", clave: "admin1234" }),
      });
      expect(bloqueado.status).toBe(429);

      const filas = await db.select().from(intentosAcceso);
      const clavesLoopback = new Set([
        "admin:127.0.0.1",
        "admin:::1",
        "admin:::ffff:127.0.0.1",
      ]);
      expect(filas.some((f) => clavesLoopback.has(f.clave))).toBe(true);
      expect(filas.some((f) => f.clave === "admin:local")).toBe(false);
    } finally {
      await servidor.stop();
    }
  });

  test("con 20 meseros activos indexados ejecuta a lo sumo 1 Argon2id por ingreso válido, 0 en PIN inexistente y soporta concurrencia", async () => {
    await dbPruebas.limpiar();

    const hashes = await Promise.all(
      Array.from({ length: 20 }, (_, i) => Bun.password.hash(String(2001 + i))),
    );
    await db.insert(usuarios).values(
      hashes.map((credencialHash, i) => {
        const pin = String(2001 + i);
        return {
          nombre: `Mesero ${i + 1}`,
          rol: "mesero" as const,
          credencialHash,
          pinIndice: calcularIndicePin(pin, PIN_PEPPER_DEV),
        };
      }),
    );

    const verifyOriginal = Bun.password.verify;
    let verificaciones = 0;
    Bun.password.verify = ((...args: Parameters<typeof verifyOriginal>) => {
      verificaciones++;
      return verifyOriginal(...args);
    }) as typeof Bun.password.verify;

    try {
      verificaciones = 0;
      const ultimo = await loginPin("2020", "10.0.1.1");
      expect(ultimo.status).toBe(200);
      expect(ultimo.data.usuario.nombre).toBe("Mesero 20");
      expect(verificaciones).toBe(1);

      verificaciones = 0;
      const inexistente = await loginPin("9999", "10.0.1.2");
      expect(inexistente.status).toBe(401);
      expect(verificaciones).toBe(0);

      verificaciones = 0;
      const concurrentesValidos = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          loginPin(String(2016 + i), `10.0.1.${10 + i}`),
        ),
      );
      expect(concurrentesValidos.every((r) => r.status === 200)).toBe(true);
      expect(verificaciones).toBe(5);

      verificaciones = 0;
      const concurrentesInvalidos = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          loginPin("9999", `10.0.1.${20 + i}`),
        ),
      );
      expect(concurrentesInvalidos.every((r) => r.status === 401)).toBe(true);
      expect(verificaciones).toBe(0);
    } finally {
      Bun.password.verify = verifyOriginal;
    }
  });
});
