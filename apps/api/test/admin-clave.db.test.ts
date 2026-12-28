import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import { and, eq, isNull } from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  intentosAcceso,
  PIN_PEPPER_DEV,
  sesiones,
  usuarios,
} from "@mesa-pos/database";
import { crearApp } from "../src/app";
import { crearLimitadorIntentosPg, NOMBRE_COOKIE } from "../src/modulos/auth";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const db = dbPruebas.db;

let relojMs = Date.now();
let app: ReturnType<typeof crearApp>;
let adminId: string;
let meseroId: string;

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
  const texto = await res.text();
  return {
    res,
    status: res.status,
    texto,
    data: texto ? JSON.parse(texto) : null,
    cookie: extraerCookie(res),
    setCookies: res.headers.getSetCookie(),
  };
}

async function loginAdmin(clave = "admin1234", ip = "10.0.10.1") {
  return pedir("/api/auth/admin", {
    metodo: "POST",
    body: { usuario: "admin", clave },
    headers: { "x-forwarded-for": ip },
  });
}

async function loginMesero(pin = "1111", ip = "10.0.10.2") {
  return pedir("/api/auth/pin", {
    metodo: "POST",
    body: { pin },
    headers: { "x-forwarded-for": ip },
  });
}

async function sesionesActivas(usuarioId: string) {
  return db
    .select()
    .from(sesiones)
    .where(and(eq(sesiones.usuarioId, usuarioId), isNull(sesiones.revocadaEn)));
}

async function abrirWs(port: number, cookie: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: {
      cookie,
      origin: `http://127.0.0.1:${port}`,
    },
  } as unknown as string[]);

  let cerrado = false;
  let resolverCierre!: () => void;
  const alCerrar = new Promise<void>((resolve) => {
    resolverCierre = resolve;
  });
  ws.onclose = () => {
    cerrado = true;
    resolverCierre();
  };

  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = (e) => reject(e);
  });

  return {
    ws,
    get cerrado() {
      return cerrado;
    },
    alCerrar,
  };
}

async function intentarUpgradeWs(port: number, cookie: string) {
  return fetch(`http://127.0.0.1:${port}/ws`, {
    headers: {
      cookie,
      origin: `http://127.0.0.1:${port}`,
      connection: "Upgrade",
      upgrade: "websocket",
      "sec-websocket-version": "13",
      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
    },
  });
}

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  relojMs = Date.now();
  await dbPruebas.limpiar();

  const [adminHash, meseroHash] = await Promise.all([
    Bun.password.hash("admin1234"),
    Bun.password.hash("1111"),
  ]);

  const [admin, mesero] = await db
    .insert(usuarios)
    .values([
      {
        nombre: "Administración",
        rol: "administrador",
        usuario: "admin",
        credencialHash: adminHash,
      },
      {
        nombre: "Ana",
        rol: "mesero",
        credencialHash: meseroHash,
        pinIndice: calcularIndicePin("1111", PIN_PEPPER_DEV),
      },
    ])
    .returning({ id: usuarios.id });

  adminId = admin!.id;
  meseroId = mesero!.id;

  app = crearApp({
    db,
    ahora: () => new Date(relojMs),
    limitador: crearLimitadorIntentosPg(db),
    cookieSecure: false,
    confiarEnProxy: true,
  });
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("PATCH /api/admin/clave: permisos, validaciones, fuerza bruta, atomicidad y sesiones", () => {
  test("rechaza solicitudes sin sesión, de mesero y de origen cruzado", async () => {
    const sinSesion = await pedir("/api/admin/clave", {
      metodo: "PATCH",
      body: { claveActual: "admin1234", claveNueva: "nuevaClave2026" },
    });
    expect(sinSesion.status).toBe(401);
    expect(sinSesion.data.codigo).toBe("NO_AUTENTICADO");

    const mesero = await loginMesero();
    expect(mesero.status).toBe(200);
    const comoMesero = await pedir("/api/admin/clave", {
      metodo: "PATCH",
      cookie: mesero.cookie,
      body: { claveActual: "admin1234", claveNueva: "nuevaClave2026" },
    });
    expect(comoMesero.status).toBe(403);
    expect(comoMesero.data.codigo).toBe("SIN_PERMISO");

    const admin = await loginAdmin();
    expect(admin.status).toBe(200);
    const origenInvalido = await pedir("/api/admin/clave", {
      metodo: "PATCH",
      cookie: admin.cookie,
      headers: { origin: "https://atacante.example" },
      body: { claveActual: "admin1234", claveNueva: "nuevaClave2026" },
    });
    expect(origenInvalido.status).toBe(403);
    expect(origenInvalido.data.codigo).toBe("ORIGEN_INVALIDO");
  });

  test("valida campos requeridos, longitud, espacios y contraseña repetida sin revocar sesiones", async () => {
    const admin = await loginAdmin();
    expect(admin.status).toBe(200);

    const casos: Array<{
      body: unknown;
      codigo: string;
    }> = [
      { body: { claveActual: "admin1234" }, codigo: "DATOS_INVALIDOS" },
      {
        body: { claveActual: "", claveNueva: "nuevaClave2026" },
        codigo: "CLAVE_INVALIDA",
      },
      {
        body: { claveActual: "admin1234", claveNueva: "corta7" },
        codigo: "CLAVE_INVALIDA",
      },
      {
        body: { claveActual: "admin1234", claveNueva: "        " },
        codigo: "CLAVE_INVALIDA",
      },
      {
        body: {
          claveActual: "admin1234",
          claveNueva: "a".repeat(LIMITES_CONTRATO.claveAdminMax + 1),
        },
        codigo: "CLAVE_INVALIDA",
      },
      {
        body: { claveActual: "admin1234", claveNueva: "admin1234" },
        codigo: "CLAVE_SIN_CAMBIOS",
      },
    ];

    for (const caso of casos) {
      const res = await pedir("/api/admin/clave", {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: caso.body,
      });
      expect(res.status).toBe(400);
      expect(res.data.codigo).toBe(caso.codigo);
    }

    // La sesión sigue vigente y no se registró fallo en intentos_acceso.
    expect((await pedir("/api/auth/yo", { cookie: admin.cookie })).status).toBe(
      200,
    );
    expect(await db.select().from(intentosAcceso)).toHaveLength(0);
  });

  test("rechaza contraseña actual incorrecta, aplica bloqueo progresivo y limpia intentos tras éxito", async () => {
    const admin = await loginAdmin();
    expect(admin.status).toBe(200);

    for (let i = 1; i <= 4; i++) {
      const fallo = await pedir("/api/admin/clave", {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { claveActual: "incorrecta", claveNueva: "nuevaClave2026" },
      });
      expect(fallo.status).toBe(400);
      expect(fallo.data.codigo).toBe("CLAVE_ACTUAL_INCORRECTA");
      expect(fallo.res.headers.get("retry-after")).toBeNull();
    }

    // 5to fallo activa espera de 5 segundos.
    const quinto = await pedir("/api/admin/clave", {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { claveActual: "incorrecta", claveNueva: "nuevaClave2026" },
    });
    expect(quinto.status).toBe(400);
    expect(quinto.data.codigo).toBe("CLAVE_ACTUAL_INCORRECTA");
    expect(quinto.res.headers.get("retry-after")).toBe("5");

    // Incluso con la contraseña correcta, responde 429 mientras dure el bloqueo.
    const bloqueado = await pedir("/api/admin/clave", {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { claveActual: "admin1234", claveNueva: "nuevaClave2026" },
    });
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.data.codigo).toBe("LIMITE_INTENTOS");
    expect(bloqueado.res.headers.get("retry-after")).toBe("5");

    // La sesión del administrador no fue revocada por errores de validación/contraseña.
    expect(await sesionesActivas(adminId)).toHaveLength(1);

    // Al pasar el tiempo de espera, el cambio válido funciona y limpia el contador.
    relojMs += 6_000;
    const ok = await pedir("/api/admin/clave", {
      metodo: "PATCH",
      cookie: admin.cookie,
      body: { claveActual: "admin1234", claveNueva: "nuevaClave2026" },
    });
    expect(ok.status).toBe(200);
    expect(ok.data).toEqual({ ok: true });
    expect(
      await db
        .select()
        .from(intentosAcceso)
        .where(eq(intentosAcceso.clave, `admin_clave:${adminId}`)),
    ).toHaveLength(0);
  });

  test("actualiza hash Argon2id atómicamente, revoca todas las sesiones y WebSockets del admin sin afectar meseros y permite reingreso con nueva clave", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo iniciar servidor de prueba");

    try {
      const [adminDisp1, adminDisp2, mesero] = await Promise.all([
        loginAdmin("admin1234", "10.0.20.1"),
        loginAdmin("admin1234", "10.0.20.2"),
        loginMesero("1111", "10.0.20.3"),
      ]);
      expect(adminDisp1.status).toBe(200);
      expect(adminDisp2.status).toBe(200);
      expect(mesero.status).toBe(200);
      expect(await sesionesActivas(adminId)).toHaveLength(2);

      const wsAdmin1 = await abrirWs(port, adminDisp1.cookie);
      const wsAdmin2 = await abrirWs(port, adminDisp2.cookie);
      const wsMesero = await abrirWs(port, mesero.cookie);

      try {
        const [antes] = await db
          .select({ credencialHash: usuarios.credencialHash })
          .from(usuarios)
          .where(eq(usuarios.id, adminId));

        const res = await fetch(`http://127.0.0.1:${port}/api/admin/clave`, {
          method: "PATCH",
          headers: {
            cookie: adminDisp1.cookie,
            origin: `http://127.0.0.1:${port}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            claveActual: "admin1234",
            claveNueva: "NuevaClaveSegura#2026",
          }),
        });
        const texto = await res.text();
        expect(res.status).toBe(200);
        expect(JSON.parse(texto)).toEqual({ ok: true });
        expect(texto).not.toContain("admin1234");
        expect(texto).not.toContain("NuevaClaveSegura#2026");
        expect(texto).not.toContain("$argon2");

        const setCookie =
          res.headers.getSetCookie()[0] ?? res.headers.get("set-cookie") ?? "";
        expect(setCookie).toContain(`${NOMBRE_COOKIE}=`);
        expect(setCookie).toContain("Max-Age=0");

        // Hash actualizado con Argon2id.
        const [despues] = await db
          .select({ credencialHash: usuarios.credencialHash })
          .from(usuarios)
          .where(eq(usuarios.id, adminId));
        expect(despues!.credencialHash).not.toBe(antes!.credencialHash);
        expect(despues!.credencialHash.startsWith("$argon2id$")).toBe(true);
        expect(
          await Bun.password.verify(
            "NuevaClaveSegura#2026",
            despues!.credencialHash,
          ),
        ).toBe(true);
        expect(
          await Bun.password.verify("admin1234", despues!.credencialHash),
        ).toBe(false);

        // Todas las sesiones del admin quedan revocadas en BD, HTTP y WS.
        expect(await sesionesActivas(adminId)).toHaveLength(0);
        await Promise.all([wsAdmin1.alCerrar, wsAdmin2.alCerrar]);
        expect(wsAdmin1.cerrado).toBe(true);
        expect(wsAdmin2.cerrado).toBe(true);

        expect(
          (await pedir("/api/auth/yo", { cookie: adminDisp1.cookie })).status,
        ).toBe(401);
        expect(
          (await pedir("/api/auth/yo", { cookie: adminDisp2.cookie })).status,
        ).toBe(401);
        expect((await intentarUpgradeWs(port, adminDisp1.cookie)).status).toBe(
          401,
        );
        expect((await intentarUpgradeWs(port, adminDisp2.cookie)).status).toBe(
          401,
        );

        // El mesero sigue conectado y activo sin alteraciones.
        expect(await sesionesActivas(meseroId)).toHaveLength(1);
        expect(wsMesero.cerrado).toBe(false);
        expect(wsMesero.ws.readyState).toBe(WebSocket.OPEN);
        expect(
          (await pedir("/api/auth/yo", { cookie: mesero.cookie })).status,
        ).toBe(200);

        // La contraseña anterior falla y la nueva permite iniciar sesión y abrir WS.
        const loginViejo = await loginAdmin("admin1234", "10.0.20.4");
        expect(loginViejo.status).toBe(401);
        expect(loginViejo.data.codigo).toBe("CREDENCIALES_INVALIDAS");

        const loginNuevo = await loginAdmin(
          "NuevaClaveSegura#2026",
          "10.0.20.5",
        );
        expect(loginNuevo.status).toBe(200);
        expect(loginNuevo.cookie.startsWith(`${NOMBRE_COOKIE}=`)).toBe(true);

        const wsNuevo = await abrirWs(port, loginNuevo.cookie);
        expect(wsNuevo.cerrado).toBe(false);
        wsNuevo.ws.close();
      } finally {
        wsAdmin1.ws.close();
        wsAdmin2.ws.close();
        wsMesero.ws.close();
      }
    } finally {
      await servidor.stop();
    }
  });

  test("permite rotar una contraseña actual existente mayor a 128 caracteres y revoca sesiones", async () => {
    const claveActualLarga = `larga-${"a".repeat(LIMITES_CONTRATO.claveAdminMax + 32)}`;
    const hashLargo = await Bun.password.hash(claveActualLarga);
    await db
      .update(usuarios)
      .set({ credencialHash: hashLargo })
      .where(eq(usuarios.id, adminId));

    const sesion = await loginAdmin(claveActualLarga, "10.0.30.1");
    expect(sesion.status).toBe(200);
    expect(await sesionesActivas(adminId)).toHaveLength(1);

    const rotacion = await pedir("/api/admin/clave", {
      metodo: "PATCH",
      cookie: sesion.cookie,
      body: {
        claveActual: claveActualLarga,
        claveNueva: "NuevaClaveRotada2026",
      },
    });
    expect(rotacion.status).toBe(200);
    expect(rotacion.data).toEqual({ ok: true });
    expect(await sesionesActivas(adminId)).toHaveLength(0);
    expect(
      (await pedir("/api/auth/yo", { cookie: sesion.cookie })).status,
    ).toBe(401);

    const falloVieja = await loginAdmin(claveActualLarga, "10.0.30.2");
    expect(falloVieja.status).toBe(401);

    const ingresoNuevo = await loginAdmin("NuevaClaveRotada2026", "10.0.30.3");
    expect(ingresoNuevo.status).toBe(200);
  });
});
