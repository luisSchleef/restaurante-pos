import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { and, eq, isNull } from "@mesa-pos/database/orm";
import {
  calcularIndicePin,
  mesas,
  PIN_PEPPER_DEV,
  productos,
  sesiones,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { crearApp } from "../src/app";
import { crearLimitadorIntentos, NOMBRE_COOKIE } from "../src/modulos/auth";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const dbReal = dbPruebas.db;

type ContextoSolicitud = {
  etiqueta: "login" | "admin" | "normal";
};

type GanchosDb = {
  antesDeCrearSesionLogin?: () => Promise<void>;
  despuesDeBloquearUsuarioEnLogin?: () => Promise<void>;
  despuesDeActualizarUsuarioEnAdmin?: () => Promise<void>;
};

const contextoSolicitud = new AsyncLocalStorage<ContextoSolicitud>();

function crearDeferred() {
  let resolver!: () => void;
  const promesa = new Promise<void>((resolve) => {
    resolver = resolve;
  });
  return { promesa, resolver };
}

function envolverThenable<T extends PromiseLike<unknown>>(
  query: T,
  antes: () => Promise<void>,
): T {
  const thenOriginal = query.then.bind(query);
  return new Proxy(query as object, {
    get(qTarget, qProp, qReceiver) {
      if (qProp === "then") {
        return (
          onFulfilled?: (v: unknown) => unknown,
          onRejected?: (e: unknown) => unknown,
        ) =>
          Promise.resolve()
            .then(() => antes())
            .then(() => thenOriginal(onFulfilled, onRejected));
      }
      return Reflect.get(qTarget, qProp, qReceiver);
    },
  }) as T;
}

function crearDbInstrumentada(db: Database, ganchos: GanchosDb): Database {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "insert") {
        return ((tabla: unknown) => {
          const builder = (
            target.insert as (t: unknown) => {
              values: (...args: unknown[]) => PromiseLike<unknown>;
            }
          )(tabla);
          if (
            tabla !== sesiones ||
            contextoSolicitud.getStore()?.etiqueta !== "login" ||
            !ganchos.antesDeCrearSesionLogin
          ) {
            return builder;
          }
          const gancho = ganchos.antesDeCrearSesionLogin;
          const valuesOriginal = builder.values.bind(builder);
          builder.values = (...args: unknown[]) =>
            envolverThenable(valuesOriginal(...args), gancho);
          return builder;
        }) as typeof target.insert;
      }

      if (prop === "transaction") {
        return (async (
          cb: (tx: unknown) => Promise<unknown>,
          config?: unknown,
        ) => {
          const etiqueta = contextoSolicitud.getStore()?.etiqueta;
          if (etiqueta === "login" && ganchos.antesDeCrearSesionLogin) {
            await ganchos.antesDeCrearSesionLogin();
          }
          return (
            target.transaction as (
              fn: (tx: unknown) => Promise<unknown>,
              cfg?: unknown,
            ) => Promise<unknown>
          )(async (tx) => {
            if (
              etiqueta === "login" &&
              ganchos.despuesDeBloquearUsuarioEnLogin
            ) {
              const gancho = ganchos.despuesDeBloquearUsuarioEnLogin;
              const txProxy = new Proxy(tx as object, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp === "insert") {
                    return (tabla: unknown) => {
                      const builder = (
                        txTarget as {
                          insert: (t: unknown) => {
                            values: (...a: unknown[]) => PromiseLike<unknown>;
                          };
                        }
                      ).insert(tabla);
                      if (tabla !== sesiones) return builder;
                      const valuesOriginal = builder.values.bind(builder);
                      builder.values = (...args: unknown[]) =>
                        envolverThenable(valuesOriginal(...args), gancho);
                      return builder;
                    };
                  }
                  return Reflect.get(txTarget, txProp, txReceiver);
                },
              });
              return cb(txProxy);
            }

            if (
              etiqueta === "admin" &&
              ganchos.despuesDeActualizarUsuarioEnAdmin
            ) {
              const gancho = ganchos.despuesDeActualizarUsuarioEnAdmin;
              const txProxy = new Proxy(tx as object, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp === "update") {
                    return (tabla: unknown) => {
                      const builder = (
                        txTarget as {
                          update: (t: unknown) => {
                            set: (...a: unknown[]) => {
                              where: (...b: unknown[]) => PromiseLike<unknown>;
                            };
                          };
                        }
                      ).update(tabla);
                      if (tabla !== sesiones) return builder;
                      const setOriginal = builder.set.bind(builder);
                      builder.set = (...setArgs: unknown[]) => {
                        const whereHolder = setOriginal(...setArgs);
                        const whereOriginal =
                          whereHolder.where.bind(whereHolder);
                        whereHolder.where = (...whereArgs: unknown[]) =>
                          envolverThenable(whereOriginal(...whereArgs), gancho);
                        return whereHolder;
                      };
                      return builder;
                    };
                  }
                  return Reflect.get(txTarget, txProp, txReceiver);
                },
              });
              return cb(txProxy);
            }

            return cb(tx);
          }, config);
        }) as typeof target.transaction;
      }

      return Reflect.get(target, prop, receiver);
    },
  });
}

let relojMs = Date.now();
let ganchos: GanchosDb = {};
let app: ReturnType<typeof crearApp>;
let anaId: string;
let adminId: string;
let mesa4Id: string;
let platoId: string;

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
    etiqueta?: ContextoSolicitud["etiqueta"];
  } = {},
) {
  const headers: Record<string, string> = {
    host: "localhost",
    ...opciones.headers,
  };
  if (opciones.cookie) headers.cookie = opciones.cookie;
  if (opciones.body !== undefined) headers["content-type"] = "application/json";

  const ejecutar = () =>
    app.handle(
      new Request(`http://localhost${ruta}`, {
        method: opciones.metodo ?? "GET",
        headers,
        body:
          opciones.body !== undefined
            ? JSON.stringify(opciones.body)
            : undefined,
      }),
    );

  const res = await contextoSolicitud.run(
    { etiqueta: opciones.etiqueta ?? "normal" },
    ejecutar,
  );
  const texto = await res.text();
  const data = texto ? JSON.parse(texto) : null;
  return {
    res,
    status: res.status,
    data,
    texto,
    cookie: extraerCookie(res),
    setCookies: res.headers.getSetCookie(),
  };
}

function afirmarSinHashesExpuestos(respuesta: {
  texto: string;
  res: Response;
  data: unknown;
}) {
  expect(respuesta.texto).not.toContain("credencialHash");
  expect(respuesta.texto).not.toContain("credencial_hash");
  expect(respuesta.texto).not.toContain("$argon2");
  for (const [k, v] of respuesta.res.headers.entries()) {
    expect(k.toLowerCase()).not.toContain("hash");
    expect(v).not.toContain("$argon2");
  }
  if (
    respuesta.data &&
    typeof respuesta.data === "object" &&
    "usuario" in respuesta.data &&
    respuesta.data.usuario &&
    typeof respuesta.data.usuario === "object"
  ) {
    expect(
      Object.keys(respuesta.data.usuario as Record<string, unknown>).sort(),
    ).toEqual(["id", "nombre", "rol"]);
  }
}

async function abrirWs(port: number, cookie: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: {
      cookie,
      origin: `http://127.0.0.1:${port}`,
    },
  } as unknown as string[]);

  const cerrado = crearDeferred();
  ws.onclose = () => cerrado.resolver();

  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = (e) => reject(e);
  });

  return { ws, cerrado: cerrado.promesa };
}

async function intentarUpgradeWs(port: number, cookie: string) {
  return fetch(`http://127.0.0.1:${port}/ws`, {
    headers: {
      cookie,
      connection: "Upgrade",
      upgrade: "websocket",
      "sec-websocket-version": "13",
      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
    },
  });
}

async function sesionesActivasDe(usuarioId: string) {
  return dbReal
    .select()
    .from(sesiones)
    .where(and(eq(sesiones.usuarioId, usuarioId), isNull(sesiones.revocadaEn)));
}

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  relojMs = Date.now();
  ganchos = {};
  await dbPruebas.limpiar();

  const [anaHash, adminHash] = await Promise.all([
    Bun.password.hash("1111"),
    Bun.password.hash("admin1234"),
  ]);

  const [uAna, uAdmin] = await dbReal
    .insert(usuarios)
    .values([
      {
        nombre: "Ana",
        rol: "mesero",
        credencialHash: anaHash,
        pinIndice: calcularIndicePin("1111", PIN_PEPPER_DEV),
      },
      {
        nombre: "Administración",
        rol: "administrador",
        usuario: "admin",
        credencialHash: adminHash,
      },
    ])
    .returning();

  anaId = uAna!.id;
  adminId = uAdmin!.id;

  const [m4] = await dbReal.insert(mesas).values({ numero: 4 }).returning();
  mesa4Id = m4!.id;

  const [pPlato] = await dbReal
    .insert(productos)
    .values({ nombre: "Pollo con papas", precio: 6000 })
    .returning();
  platoId = pPlato!.id;

  const dbInstrumentada = crearDbInstrumentada(dbReal, {
    antesDeCrearSesionLogin: async () => {
      await ganchos.antesDeCrearSesionLogin?.();
    },
    despuesDeBloquearUsuarioEnLogin: async () => {
      await ganchos.despuesDeBloquearUsuarioEnLogin?.();
    },
    despuesDeActualizarUsuarioEnAdmin: async () => {
      await ganchos.despuesDeActualizarUsuarioEnAdmin?.();
    },
  });

  app = crearApp({
    db: dbInstrumentada,
    ahora: () => new Date(relojMs),
    limitador: crearLimitadorIntentos(),
    cookieSecure: false,
    confiarEnProxy: true,
  });
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("Concurrencia entre cambio de credenciales, revocación y creación de sesión", () => {
  test("cambiar PIN tras autenticar y antes de crear sesión rechaza el ingreso con PIN viejo en HTTP y WS sin exponer hashes", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");

    try {
      const admin = await pedir("/api/auth/admin", {
        metodo: "POST",
        body: { usuario: "admin", clave: "admin1234" },
        headers: { "x-forwarded-for": "10.0.1.10" },
      });
      expect(admin.status).toBe(200);
      afirmarSinHashesExpuestos(admin);

      const sesionNavegador = await pedir("/api/auth/admin", {
        metodo: "POST",
        body: { usuario: "admin", clave: "admin1234" },
        headers: { "x-forwarded-for": "10.0.1.11" },
      });
      expect(sesionNavegador.status).toBe(200);

      const anaPrevia = await pedir("/api/auth/pin", {
        metodo: "POST",
        body: { pin: "1111" },
        headers: { "x-forwarded-for": "10.0.1.1" },
      });
      expect(anaPrevia.status).toBe(200);
      afirmarSinHashesExpuestos(anaPrevia);

      const wsPrevio = await abrirWs(port, anaPrevia.cookie);

      let cambioEjecutado = false;
      ganchos.antesDeCrearSesionLogin = async () => {
        if (cambioEjecutado) return;
        cambioEjecutado = true;
        const cambio = await pedir(`/api/admin/meseros/${anaId}/pin`, {
          metodo: "PATCH",
          cookie: admin.cookie,
          body: { pin: "7391" },
          etiqueta: "admin",
        });
        expect(cambio.status).toBe(200);
      };

      const ingresoIntercalado = await pedir("/api/auth/pin", {
        metodo: "POST",
        cookie: sesionNavegador.cookie,
        body: { pin: "1111" },
        headers: { "x-forwarded-for": "10.0.1.2" },
        etiqueta: "login",
      });

      expect(cambioEjecutado).toBe(true);
      expect(ingresoIntercalado.status).toBe(401);
      expect(ingresoIntercalado.data.codigo).toBe("CREDENCIALES_INVALIDAS");
      expect(ingresoIntercalado.setCookies).toHaveLength(0);
      expect(ingresoIntercalado.cookie).toBe("");
      afirmarSinHashesExpuestos(ingresoIntercalado);

      // No queda ninguna sesión activa para Ana y el WS previo fue cerrado.
      expect(await sesionesActivasDe(anaId)).toHaveLength(0);
      await wsPrevio.cerrado;
      expect(
        (await pedir("/api/auth/yo", { cookie: anaPrevia.cookie })).status,
      ).toBe(401);
      expect((await intentarUpgradeWs(port, anaPrevia.cookie)).status).toBe(
        401,
      );

      // El fallo del ingreso con PIN vencido no revoca la sesión previa del navegador.
      const navegadorSigueActivo = await pedir("/api/auth/yo", {
        cookie: sesionNavegador.cookie,
      });
      expect(navegadorSigueActivo.status).toBe(200);
      expect(navegadorSigueActivo.data.usuario.rol).toBe("administrador");
      afirmarSinHashesExpuestos(navegadorSigueActivo);

      // El nuevo PIN funciona con normalidad en HTTP y WS sin exponer hashes.
      ganchos.antesDeCrearSesionLogin = undefined;
      const anaNueva = await pedir("/api/auth/pin", {
        metodo: "POST",
        body: { pin: "7391" },
        headers: { "x-forwarded-for": "10.0.1.3" },
      });
      expect(anaNueva.status).toBe(200);
      expect(anaNueva.cookie.startsWith(`${NOMBRE_COOKIE}=`)).toBe(true);
      afirmarSinHashesExpuestos(anaNueva);

      const yoNueva = await pedir("/api/auth/yo", { cookie: anaNueva.cookie });
      expect(yoNueva.status).toBe(200);
      expect(yoNueva.data.usuario).toEqual({
        id: anaId,
        nombre: "Ana",
        rol: "mesero",
      });
      afirmarSinHashesExpuestos(yoNueva);

      const wsNuevo = await abrirWs(port, anaNueva.cookie);
      const mensajes: string[] = [];
      wsNuevo.ws.onmessage = (ev) => mensajes.push(String(ev.data));

      const pedido = await pedir(`/api/mesas/${mesa4Id}/pedidos`, {
        metodo: "POST",
        cookie: anaNueva.cookie,
        body: {
          clave: "post-cambio-pin-1",
          cuentaId: null,
          version: 0,
          lineas: [{ productoId: platoId, cantidad: 1 }],
        },
      });
      expect(pedido.status).toBe(201);
      await new Promise((r) => setTimeout(r, 80));
      expect(mensajes.some((m) => m.includes('"salon"'))).toBe(true);
      wsNuevo.ws.close();
    } finally {
      await servidor.stop();
    }
  });

  test("desactivar mesero tras autenticar y antes de crear sesión rechaza el ingreso sin crear sesión", async () => {
    const admin = await pedir("/api/auth/admin", {
      metodo: "POST",
      body: { usuario: "admin", clave: "admin1234" },
    });
    expect(admin.status).toBe(200);

    let desactivado = false;
    ganchos.antesDeCrearSesionLogin = async () => {
      if (desactivado) return;
      desactivado = true;
      const res = await pedir(`/api/admin/meseros/${anaId}`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { activo: false },
        etiqueta: "admin",
      });
      expect(res.status).toBe(200);
    };

    const ingreso = await pedir("/api/auth/pin", {
      metodo: "POST",
      body: { pin: "1111" },
      headers: { "x-forwarded-for": "10.0.2.1" },
      etiqueta: "login",
    });

    expect(desactivado).toBe(true);
    expect(ingreso.status).toBe(401);
    expect(ingreso.data.codigo).toBe("CREDENCIALES_INVALIDAS");
    expect(ingreso.setCookies).toHaveLength(0);
    expect(await sesionesActivasDe(anaId)).toHaveLength(0);
  });

  test("bloqueo de fila serializa cambio de PIN en curso antes de crear sesión (admin bloquea primero)", async () => {
    const admin = await pedir("/api/auth/admin", {
      metodo: "POST",
      body: { usuario: "admin", clave: "admin1234" },
    });
    expect(admin.status).toBe(200);

    const adminActualizoUsuario = crearDeferred();
    const liberarAdmin = crearDeferred();
    const loginListoParaCrearSesion = crearDeferred();
    const liberarLogin = crearDeferred();

    ganchos.antesDeCrearSesionLogin = async () => {
      loginListoParaCrearSesion.resolver();
      await liberarLogin.promesa;
    };

    ganchos.despuesDeActualizarUsuarioEnAdmin = async () => {
      adminActualizoUsuario.resolver();
      await liberarAdmin.promesa;
    };

    // 1. El login autentica el PIN viejo y se detiene justo antes de crear la sesión.
    let loginFinalizo = false;
    const promesaLogin = pedir("/api/auth/pin", {
      metodo: "POST",
      body: { pin: "1111" },
      headers: { "x-forwarded-for": "10.0.3.1" },
      etiqueta: "login",
    }).then((r) => {
      loginFinalizo = true;
      return r;
    });
    let promesaAdmin: ReturnType<typeof pedir> | null = null;
    try {
      await loginListoParaCrearSesion.promesa;

      // 2. Admin actualiza credencial_hash y mantiene el bloqueo de fila sin confirmar todavía.
      promesaAdmin = pedir(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "7391" },
        etiqueta: "admin",
      });
      await adminActualizoUsuario.promesa;

      // 3. Liberamos el login: debe quedar bloqueado en PostgreSQL esperando el commit de admin.
      liberarLogin.resolver();
      await new Promise((r) => setTimeout(r, 80));
      expect(loginFinalizo).toBe(false);

      // 4. Confirmamos admin: el login despierta, ve la credencial cambiada y falla con 401.
      liberarAdmin.resolver();
      const [resAdmin, resLogin] = await Promise.all([
        promesaAdmin,
        promesaLogin,
      ]);

      expect(resAdmin.status).toBe(200);
      expect(resLogin.status).toBe(401);
      expect(resLogin.setCookies).toHaveLength(0);
      expect(await sesionesActivasDe(anaId)).toHaveLength(0);
    } finally {
      liberarLogin.resolver();
      liberarAdmin.resolver();
      await Promise.allSettled([
        promesaLogin,
        ...(promesaAdmin ? [promesaAdmin] : []),
      ]);
    }
  });

  test("bloqueo de fila serializa creación de sesión antes de cambio de PIN y garantiza su revocación (login bloquea primero)", async () => {
    const servidor = app.listen(0);
    const port = servidor.server?.port;
    if (!port) throw new Error("No se pudo abrir puerto de prueba WS");

    const loginBloqueoFila = crearDeferred();
    const liberarLogin = crearDeferred();
    let bloqueoObservado = false;

    ganchos.despuesDeBloquearUsuarioEnLogin = async () => {
      bloqueoObservado = true;
      loginBloqueoFila.resolver();
      await liberarLogin.promesa;
    };

    let promesaLogin: ReturnType<typeof pedir> | null = null;
    let promesaAdmin: ReturnType<typeof pedir> | null = null;

    try {
      const admin = await pedir("/api/auth/admin", {
        metodo: "POST",
        body: { usuario: "admin", clave: "admin1234" },
      });
      expect(admin.status).toBe(200);

      // 1. Login adquiere FOR SHARE sobre usuarios y se pausa justo antes del INSERT en sesiones.
      promesaLogin = pedir("/api/auth/pin", {
        metodo: "POST",
        body: { pin: "1111" },
        headers: { "x-forwarded-for": "10.0.4.1" },
        etiqueta: "login",
      });
      await Promise.race([loginBloqueoFila.promesa, promesaLogin]);
      expect(bloqueoObservado).toBe(true);

      // 2. Admin intenta cambiar el PIN: debe quedar bloqueado esperando el commit de login.
      let adminFinalizo = false;
      promesaAdmin = pedir(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { pin: "7391" },
        etiqueta: "admin",
      }).then((r) => {
        adminFinalizo = true;
        return r;
      });

      await new Promise((r) => setTimeout(r, 80));
      expect(adminFinalizo).toBe(false);

      // 3. Login confirma la sesión; admin despierta, cambia PIN y revoca esa sesión en la misma transacción.
      liberarLogin.resolver();
      const [resLogin, resAdmin] = await Promise.all([
        promesaLogin,
        promesaAdmin,
      ]);

      expect(resAdmin.status).toBe(200);
      expect(resLogin.status).toBe(200);
      expect(resLogin.cookie.startsWith(`${NOMBRE_COOKIE}=`)).toBe(true);
      afirmarSinHashesExpuestos(resLogin);

      // La sesión emitida antes del cambio de PIN queda revocada en BD, HTTP y WS.
      expect(await sesionesActivasDe(anaId)).toHaveLength(0);
      expect(
        (await pedir("/api/auth/yo", { cookie: resLogin.cookie })).status,
      ).toBe(401);
      expect((await intentarUpgradeWs(port, resLogin.cookie)).status).toBe(401);
    } finally {
      liberarLogin.resolver();
      await Promise.allSettled([
        ...(promesaLogin ? [promesaLogin] : []),
        ...(promesaAdmin ? [promesaAdmin] : []),
      ]);
      await servidor.stop();
    }
  });

  test("cambio de credencial de administrador entre autenticación y creación de sesión también rechaza el ingreso", async () => {
    let hashActualizado = false;
    ganchos.antesDeCrearSesionLogin = async () => {
      if (hashActualizado) return;
      hashActualizado = true;
      const nuevoHash = await Bun.password.hash("nueva-clave-admin-9999");
      await dbReal
        .update(usuarios)
        .set({ credencialHash: nuevoHash })
        .where(eq(usuarios.id, adminId));
    };

    const ingresoAdmin = await pedir("/api/auth/admin", {
      metodo: "POST",
      body: { usuario: "admin", clave: "admin1234" },
      headers: { "x-forwarded-for": "10.0.5.1" },
      etiqueta: "login",
    });

    expect(hashActualizado).toBe(true);
    expect(ingresoAdmin.status).toBe(401);
    expect(ingresoAdmin.data.codigo).toBe("CREDENCIALES_INVALIDAS");
    expect(ingresoAdmin.setCookies).toHaveLength(0);
    expect(await sesionesActivasDe(adminId)).toHaveLength(0);
    afirmarSinHashesExpuestos(ingresoAdmin);
  });

  test("editar solo el nombre del mesero entre autenticación y creación de sesión permite el ingreso", async () => {
    const admin = await pedir("/api/auth/admin", {
      metodo: "POST",
      body: { usuario: "admin", clave: "admin1234" },
    });
    expect(admin.status).toBe(200);

    let renombrado = false;
    ganchos.antesDeCrearSesionLogin = async () => {
      if (renombrado) return;
      renombrado = true;
      const res = await pedir(`/api/admin/meseros/${anaId}`, {
        metodo: "PATCH",
        cookie: admin.cookie,
        body: { nombre: "Ana María" },
        etiqueta: "admin",
      });
      expect(res.status).toBe(200);
    };

    const ingreso = await pedir("/api/auth/pin", {
      metodo: "POST",
      body: { pin: "1111" },
      headers: { "x-forwarded-for": "10.0.6.1" },
      etiqueta: "login",
    });

    expect(renombrado).toBe(true);
    expect(ingreso.status).toBe(200);
    expect(ingreso.cookie.startsWith(`${NOMBRE_COOKIE}=`)).toBe(true);
    afirmarSinHashesExpuestos(ingreso);

    const yo = await pedir("/api/auth/yo", { cookie: ingreso.cookie });
    expect(yo.status).toBe(200);
    expect(yo.data.usuario.nombre).toBe("Ana María");
    afirmarSinHashesExpuestos(yo);
  });
});
