import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import {
  calcularIndicePin,
  PIN_PEPPER_DEV,
  sesiones,
  usuarios,
  type Database,
} from "@mesa-pos/database";
import { crearApp } from "../src/app";
import { crearHubTiempoReal } from "../src/http/websocket";
import {
  crearLimitadorIntentos,
  crearSesion,
  NOMBRE_COOKIE,
  TTL_SESION_MS,
} from "../src/modulos/auth";
import { crearDbPruebas } from "./db";

const dbPruebas = crearDbPruebas();
const dbReal = dbPruebas.db;

function crearDeferred() {
  let resolver!: () => void;
  const promesa = new Promise<void>((resolve) => {
    resolver = resolve;
  });
  return { promesa, resolver };
}

function envolverResultadoThenable<T extends PromiseLike<unknown>>(
  query: T,
  despuesDeResolver: () => Promise<void>,
): T {
  const thenOriginal = query.then.bind(query);
  Reflect.set(
    query as object,
    "then",
    (
      onFulfilled?: (v: unknown) => unknown,
      onRejected?: (e: unknown) => unknown,
    ) =>
      thenOriginal(async (valor) => {
        await despuesDeResolver();
        return onFulfilled ? onFulfilled(valor) : valor;
      }, onRejected),
  );
  return query;
}

type EstadoInstrumentacion = {
  consultasSesiones: number;
  pausaProximaConsultaSesion: (() => Promise<void>) | null;
};

function crearDbInstrumentada(
  db: Database,
  estado: EstadoInstrumentacion,
): Database {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === "select") {
        return ((...args: Parameters<typeof target.select>) => {
          const builder = target.select(...args);
          const fromOriginal = builder.from.bind(builder);
          builder.from = ((tabla: unknown) => {
            const resultado = fromOriginal(
              tabla as Parameters<typeof fromOriginal>[0],
            );
            if (tabla !== sesiones) return resultado;
            estado.consultasSesiones++;
            const pausa = estado.pausaProximaConsultaSesion;
            if (!pausa) return resultado;
            estado.pausaProximaConsultaSesion = null;
            return envolverResultadoThenable(
              resultado as unknown as PromiseLike<unknown>,
              pausa,
            ) as unknown as typeof resultado;
          }) as typeof builder.from;
          return builder;
        }) as typeof target.select;
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

function extraerCookie(res: Response): string {
  const cookies = res.headers.getSetCookie();
  const primera = cookies[0] ?? res.headers.get("set-cookie") ?? "";
  return primera.split(";")[0] ?? "";
}

async function esperar(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function crearClienteWs(
  port: number,
  cookie: string,
  headersExtra?: Record<string, string>,
) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, {
    headers: {
      cookie,
      origin: `http://127.0.0.1:${port}`,
      ...headersExtra,
    },
  } as unknown as string[]);

  const mensajes: string[] = [];
  let abierto = false;
  let cerrado = false;
  let errorEvento = false;

  const alAbrir = crearDeferred();
  const alCerrar = crearDeferred();
  const alTerminarIntento = crearDeferred();

  ws.onopen = () => {
    abierto = true;
    alAbrir.resolver();
  };
  ws.onmessage = (ev) => {
    mensajes.push(String(ev.data));
  };
  ws.onerror = () => {
    errorEvento = true;
    alTerminarIntento.resolver();
  };
  ws.onclose = () => {
    cerrado = true;
    alCerrar.resolver();
    alTerminarIntento.resolver();
  };

  return {
    ws,
    mensajes,
    get abierto() {
      return abierto;
    },
    get cerrado() {
      return cerrado;
    },
    get errorEvento() {
      return errorEvento;
    },
    alAbrir: alAbrir.promesa,
    alCerrar: alCerrar.promesa,
    alTerminarIntento: alTerminarIntento.promesa,
  };
}

let relojMs = Date.now();
let estadoDb: EstadoInstrumentacion;
let app: ReturnType<typeof crearApp>;
let servidor: ReturnType<typeof app.listen>;
let port: number;
let adminCookie: string;
let anaId: string;
let luisId: string;

async function pedirHttp(
  ruta: string,
  opciones: {
    metodo?: string;
    cookie?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = {
    origin: `http://127.0.0.1:${port}`,
    ...opciones.headers,
  };
  if (opciones.cookie) headers.cookie = opciones.cookie;
  if (opciones.body !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(`http://127.0.0.1:${port}${ruta}`, {
    method: opciones.metodo ?? "GET",
    headers,
    body:
      opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
  });
  const texto = await res.text();
  return {
    res,
    status: res.status,
    data: texto ? JSON.parse(texto) : null,
    cookie: extraerCookie(res),
  };
}

async function dispararEventoTiempoReal(nuevoNombre: string) {
  const res = await pedirHttp(`/api/admin/meseros/${luisId}`, {
    metodo: "PATCH",
    cookie: adminCookie,
    body: { nombre: nuevoNombre },
  });
  expect(res.status).toBe(200);
}

beforeAll(async () => {
  await dbPruebas.preparar();
});

beforeEach(async () => {
  await dbPruebas.limpiar();
  relojMs = Date.now();
  estadoDb = {
    consultasSesiones: 0,
    pausaProximaConsultaSesion: null,
  };

  const [admin] = await dbReal
    .insert(usuarios)
    .values({
      nombre: "Admin",
      rol: "administrador",
      usuario: "admin",
      credencialHash: await Bun.password.hash("admin1234"),
    })
    .returning({ id: usuarios.id });

  const [ana] = await dbReal
    .insert(usuarios)
    .values({
      nombre: "Ana",
      rol: "mesero",
      credencialHash: await Bun.password.hash("1111"),
      pinIndice: calcularIndicePin("1111", PIN_PEPPER_DEV),
    })
    .returning({ id: usuarios.id });

  const [luis] = await dbReal
    .insert(usuarios)
    .values({
      nombre: "Luis",
      rol: "mesero",
      credencialHash: await Bun.password.hash("2222"),
      pinIndice: calcularIndicePin("2222", PIN_PEPPER_DEV),
    })
    .returning({ id: usuarios.id });

  anaId = ana!.id;
  luisId = luis!.id;

  const tokenAdmin = await crearSesion(dbReal, admin!.id, new Date(relojMs));
  adminCookie = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenAdmin)}`;

  app = crearApp({
    db: crearDbInstrumentada(dbReal, estadoDb),
    ahora: () => new Date(relojMs),
    cookieSecure: false,
    limitador: crearLimitadorIntentos(),
  });
  servidor = app.listen(0);
  const puerto = servidor.server?.port;
  if (!puerto) throw new Error("No se pudo iniciar servidor de prueba WS");
  port = puerto;
});

afterAll(async () => {
  await dbPruebas.cerrar();
});

describe("WebSocket /ws: sincronización de revocación entre beforeHandle y open", () => {
  test("cambio de PIN durante la apertura de /ws impide dejar conexión abierta o recibir eventos", async () => {
    const tokenAna = await crearSesion(dbReal, anaId, new Date(relojMs));
    const cookieAna = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenAna)}`;

    const sesionLeida = crearDeferred();
    const liberarHandshake = crearDeferred();
    estadoDb.pausaProximaConsultaSesion = async () => {
      sesionLeida.resolver();
      await liberarHandshake.promesa;
    };

    const cliente = crearClienteWs(port, cookieAna);
    try {
      await sesionLeida.promesa;

      const cambioPin = await pedirHttp(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: adminCookie,
        body: { pin: "7391" },
      });
      expect(cambioPin.status).toBe(200);

      liberarHandshake.resolver();
      await Promise.race([cliente.alTerminarIntento, esperar(300)]);

      await dispararEventoTiempoReal("Luis Evento PIN");
      await esperar(80);

      expect(cliente.cerrado || cliente.errorEvento).toBe(true);
      expect(cliente.ws.readyState).not.toBe(WebSocket.OPEN);
      expect(cliente.mensajes).toEqual([]);
    } finally {
      liberarHandshake.resolver();
      cliente.ws.close();
      await servidor.stop();
    }
  });

  test("desactivación durante la apertura de /ws impide dejar conexión abierta o recibir eventos", async () => {
    const tokenAna = await crearSesion(dbReal, anaId, new Date(relojMs));
    const cookieAna = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenAna)}`;

    const sesionLeida = crearDeferred();
    const liberarHandshake = crearDeferred();
    estadoDb.pausaProximaConsultaSesion = async () => {
      sesionLeida.resolver();
      await liberarHandshake.promesa;
    };

    const cliente = crearClienteWs(port, cookieAna);
    try {
      await sesionLeida.promesa;

      const desactivar = await pedirHttp(`/api/admin/meseros/${anaId}`, {
        metodo: "PATCH",
        cookie: adminCookie,
        body: { activo: false },
      });
      expect(desactivar.status).toBe(200);

      liberarHandshake.resolver();
      await Promise.race([cliente.alTerminarIntento, esperar(300)]);

      await dispararEventoTiempoReal("Luis Evento Desactivar");
      await esperar(80);

      expect(cliente.cerrado || cliente.errorEvento).toBe(true);
      expect(cliente.ws.readyState).not.toBe(WebSocket.OPEN);
      expect(cliente.mensajes).toEqual([]);
    } finally {
      liberarHandshake.resolver();
      cliente.ws.close();
      await servidor.stop();
    }
  });

  test("conexiones /ws ya activas se cierran y dejan de recibir eventos ante cambio de PIN y desactivación", async () => {
    const tokenAna = await crearSesion(dbReal, anaId, new Date(relojMs));
    const cookieAna = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenAna)}`;
    const clientePin = crearClienteWs(port, cookieAna);

    let clienteDesactivar: ReturnType<typeof crearClienteWs> | null = null;
    try {
      await clientePin.alAbrir;
      await dispararEventoTiempoReal("Luis Activo 1");
      await esperar(80);
      expect(clientePin.mensajes.length).toBeGreaterThan(0);

      const mensajesAntesPin = clientePin.mensajes.length;
      const cambioPin = await pedirHttp(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: adminCookie,
        body: { pin: "7391" },
      });
      expect(cambioPin.status).toBe(200);

      await Promise.race([clientePin.alCerrar, esperar(300)]);
      expect(clientePin.cerrado).toBe(true);

      await dispararEventoTiempoReal("Luis Post PIN");
      await esperar(80);
      expect(clientePin.mensajes.length).toBe(mensajesAntesPin);

      const tokenNuevoAna = await crearSesion(dbReal, anaId, new Date(relojMs));
      const cookieNuevaAna = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenNuevoAna)}`;
      clienteDesactivar = crearClienteWs(port, cookieNuevaAna);
      await clienteDesactivar.alAbrir;

      await dispararEventoTiempoReal("Luis Activo 2");
      await esperar(80);
      expect(clienteDesactivar.mensajes.length).toBeGreaterThan(0);

      const mensajesAntesDesactivar = clienteDesactivar.mensajes.length;
      const desactivar = await pedirHttp(`/api/admin/meseros/${anaId}`, {
        metodo: "PATCH",
        cookie: adminCookie,
        body: { activo: false },
      });
      expect(desactivar.status).toBe(200);

      await Promise.race([clienteDesactivar.alCerrar, esperar(300)]);
      expect(clienteDesactivar.cerrado).toBe(true);

      await dispararEventoTiempoReal("Luis Post Desactivar");
      await esperar(80);
      expect(clienteDesactivar.mensajes.length).toBe(mensajesAntesDesactivar);
    } finally {
      clientePin.ws.close();
      clienteDesactivar?.ws.close();
      await servidor.stop();
    }
  });

  test("revocar a otro usuario durante la apertura de /ws no afecta la conexión del usuario vigente", async () => {
    const tokenAna = await crearSesion(dbReal, anaId, new Date(relojMs));
    const cookieAna = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenAna)}`;

    const sesionLeida = crearDeferred();
    const liberarHandshake = crearDeferred();
    estadoDb.pausaProximaConsultaSesion = async () => {
      sesionLeida.resolver();
      await liberarHandshake.promesa;
    };

    const clienteAna = crearClienteWs(port, cookieAna);
    try {
      await sesionLeida.promesa;

      const cambioPinLuis = await pedirHttp(
        `/api/admin/meseros/${luisId}/pin`,
        {
          metodo: "PATCH",
          cookie: adminCookie,
          body: { pin: "9988" },
        },
      );
      expect(cambioPinLuis.status).toBe(200);

      liberarHandshake.resolver();
      await clienteAna.alAbrir;
      await dispararEventoTiempoReal("Luis Renombrado");
      await esperar(80);

      expect(clienteAna.cerrado).toBe(false);
      expect(clienteAna.ws.readyState).toBe(WebSocket.OPEN);
      expect(clienteAna.mensajes.length).toBeGreaterThan(0);
    } finally {
      liberarHandshake.resolver();
      clienteAna.ws.close();
      await servidor.stop();
    }
  });

  test("conserva validación de origen, expiración, eficiencia (1 consulta) y cierre normal", async () => {
    const tokenAna = await crearSesion(dbReal, anaId, new Date(relojMs));
    const cookieAna = `${NOMBRE_COOKIE}=${encodeURIComponent(tokenAna)}`;

    try {
      // Origen inválido -> 403
      const origenInvalido = await fetch(`http://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: cookieAna,
          origin: "https://atacante.example",
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      expect(origenInvalido.status).toBe(403);

      // Eficiencia: una sola consulta a sesiones y cierre normal
      estadoDb.consultasSesiones = 0;
      const cliente = crearClienteWs(port, cookieAna);
      await cliente.alAbrir;
      expect(estadoDb.consultasSesiones).toBe(1);

      cliente.ws.close();
      await Promise.race([cliente.alCerrar, esperar(300)]);
      expect(cliente.cerrado).toBe(true);

      // Expiración de sesión -> 401
      relojMs += TTL_SESION_MS + 1000;
      const expirada = await fetch(`http://127.0.0.1:${port}/ws`, {
        headers: {
          cookie: cookieAna,
          origin: `http://127.0.0.1:${port}`,
          connection: "Upgrade",
          upgrade: "websocket",
          "sec-websocket-version": "13",
          "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
        },
      });
      expect(expirada.status).toBe(401);
    } finally {
      await servidor.stop();
    }
  });

  test("tras revocación por cambio de PIN, el usuario puede reautenticarse y abrir /ws con normalidad", async () => {
    try {
      const cambioPin = await pedirHttp(`/api/admin/meseros/${anaId}/pin`, {
        metodo: "PATCH",
        cookie: adminCookie,
        body: { pin: "7391" },
      });
      expect(cambioPin.status).toBe(200);

      const login = await pedirHttp("/api/auth/pin", {
        metodo: "POST",
        body: { pin: "7391" },
      });
      expect(login.status).toBe(200);
      expect(login.cookie).toContain(`${NOMBRE_COOKIE}=`);

      estadoDb.consultasSesiones = 0;
      const cliente = crearClienteWs(port, login.cookie);
      try {
        await cliente.alAbrir;
        expect(estadoDb.consultasSesiones).toBe(1);

        await dispararEventoTiempoReal("Luis Post Relogin");
        await esperar(80);

        expect(cliente.cerrado).toBe(false);
        expect(cliente.ws.readyState).toBe(WebSocket.OPEN);
        expect(cliente.mensajes.length).toBeGreaterThan(0);
      } finally {
        cliente.ws.close();
      }
    } finally {
      await servidor.stop();
    }
  });
});

describe("crearHubTiempoReal: ventana entre beforeHandle y open", () => {
  test("rechaza registro en open si el usuario fue revocado después de capturar la versión", () => {
    const hub = crearHubTiempoReal();
    const versionAntesDeOpen = hub.versionRevocacion();

    const enviadosAna: string[] = [];
    let cerradoAna = false;
    const enviadosLuis: string[] = [];

    hub.desconectarUsuario("ana");

    const registradoAna = hub.registrar(
      "ws-ana-vieja",
      {
        usuarioId: "ana",
        enviar: (msg) => enviadosAna.push(msg),
        cerrar: () => {
          cerradoAna = true;
        },
      },
      versionAntesDeOpen,
    );
    expect(registradoAna).toBe(false);

    const registradoLuis = hub.registrar(
      "ws-luis",
      {
        usuarioId: "luis",
        enviar: (msg) => enviadosLuis.push(msg),
        cerrar: () => {},
      },
      versionAntesDeOpen,
    );
    expect(registradoLuis).toBe(true);

    hub.notificar("salon");
    expect(enviadosAna).toEqual([]);
    expect(cerradoAna).toBe(false);
    expect(enviadosLuis).toEqual([JSON.stringify({ tipo: "salon" })]);

    const versionNuevaAna = hub.versionRevocacion();
    const enviadosAnaNueva: string[] = [];
    const registradoAnaNueva = hub.registrar(
      "ws-ana-nueva",
      {
        usuarioId: "ana",
        enviar: (msg) => enviadosAnaNueva.push(msg),
        cerrar: () => {},
      },
      versionNuevaAna,
    );
    expect(registradoAnaNueva).toBe(true);

    hub.notificar("ventas");
    expect(enviadosAnaNueva).toEqual([JSON.stringify({ tipo: "ventas" })]);

    hub.eliminar("ws-ana-nueva");
    hub.notificar("salon");
    expect(enviadosAnaNueva).toEqual([JSON.stringify({ tipo: "ventas" })]);
  });
});
