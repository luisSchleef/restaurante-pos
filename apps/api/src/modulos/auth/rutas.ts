import type {
  RespuestaAuth,
  RespuestaErrorApi,
  RespuestaSalir,
  SolicitudLoginAdmin,
  SolicitudLoginPin,
} from "@mesa-pos/contracts";
import { Elysia, type HTTPHeaders, t } from "elysia";
import { ipCliente, type GuardiasSeguridad } from "../../compartido/seguridad";
import type { ConfigApp } from "../../config";
import { esquemaBody, respuestaContrato } from "../../http/contratos";
import {
  autenticarAdmin,
  autenticarPin,
  crearSesionAutenticada,
  leerCookieSesion,
  revocarSesion,
  serializarCookieSesion,
  TTL_SESION_MS,
  type IdentidadAutenticada,
} from "./sesiones";

type RespuestaSet = {
  status?: number | string;
  headers: HTTPHeaders;
};

export function rutasAuth(config: ConfigApp, guardias: GuardiasSeguridad) {
  // Serializa intentos concurrentes por clave (tipo + IP) para cerrar ventanas de carrera durante Argon2id.
  const colasPorClave = new Map<string, Promise<unknown>>();

  function enColaPorClave<T>(clave: string, fn: () => Promise<T>): Promise<T> {
    const previa = colasPorClave.get(clave) ?? Promise.resolve();
    const ejecucion = previa.then(fn);
    const limpieza = ejecucion
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (colasPorClave.get(clave) === limpieza) {
          colasPorClave.delete(clave);
        }
      });
    colasPorClave.set(clave, limpieza);
    return ejecucion;
  }

  async function procesarIngreso(
    prefijoLimite: "pin" | "admin",
    request: Request,
    ipConexion: string | null,
    set: RespuestaSet,
    mensajeFallo: string,
    autenticar: () => Promise<IdentidadAutenticada | null>,
  ): Promise<RespuestaAuth | RespuestaErrorApi> {
    const claveLimite = `${prefijoLimite}:${ipCliente(request, {
      confiarEnProxy: config.confiarEnProxy,
      ipConexion,
    })}`;
    return enColaPorClave(claveLimite, async () => {
      const now = config.ahora();
      const espera = await config.limitador.segundosEspera(
        claveLimite,
        now.getTime(),
      );
      if (espera > 0) {
        set.status = 429;
        set.headers["retry-after"] = String(espera);
        return respuestaContrato<RespuestaErrorApi>({
          error: `Demasiados intentos, espera ${espera}s`,
          codigo: "LIMITE_INTENTOS",
        });
      }

      async function registrarFalloYResponder(): Promise<RespuestaErrorApi> {
        const proxEspera = await config.limitador.registrarFallo(
          claveLimite,
          now.getTime(),
        );
        if (proxEspera > 0) {
          set.headers["retry-after"] = String(proxEspera);
        }
        set.status = 401;
        return respuestaContrato<RespuestaErrorApi>({
          error: mensajeFallo,
          codigo: "CREDENCIALES_INVALIDAS",
        });
      }

      const identidad = await autenticar();
      if (!identidad) {
        return registrarFalloYResponder();
      }

      const token = await crearSesionAutenticada(config.db, identidad, now);
      if (!token) {
        return registrarFalloYResponder();
      }

      await config.limitador.limpiar(claveLimite);
      const tokenPrevio = leerCookieSesion(request.headers.get("cookie"));
      if (tokenPrevio) {
        await revocarSesion(config.db, tokenPrevio, now);
      }
      set.headers["set-cookie"] = serializarCookieSesion(token, {
        maxAge: Math.floor(TTL_SESION_MS / 1000),
        secure: guardias.cookieSegura(request),
      });
      return respuestaContrato<RespuestaAuth>({
        usuario: {
          id: identidad.usuario.id,
          nombre: identidad.usuario.nombre,
          rol: identidad.usuario.rol,
        },
      });
    });
  }

  return new Elysia()
    .post(
      "/api/auth/pin",
      ({ body, request, set, server }) =>
        procesarIngreso(
          "pin",
          request,
          server?.requestIP(request)?.address ?? null,
          set,
          "PIN incorrecto",
          () => autenticarPin(config.db, body.pin, config.pinPepper),
        ),
      { body: esquemaBody<SolicitudLoginPin>()(t.Object({ pin: t.String() })) },
    )
    .post(
      "/api/auth/admin",
      ({ body, request, set, server }) =>
        procesarIngreso(
          "admin",
          request,
          server?.requestIP(request)?.address ?? null,
          set,
          "Usuario o contraseña incorrectos",
          () => autenticarAdmin(config.db, body.usuario, body.clave),
        ),
      {
        body: esquemaBody<SolicitudLoginAdmin>()(
          t.Object({ usuario: t.String(), clave: t.String() }),
        ),
      },
    )
    .post("/api/auth/salir", async ({ request, set }) => {
      const token = leerCookieSesion(request.headers.get("cookie"));
      if (token) {
        await revocarSesion(config.db, token, config.ahora());
      }
      set.headers["set-cookie"] = serializarCookieSesion("", {
        maxAge: 0,
        secure: guardias.cookieSegura(request),
      });
      return respuestaContrato<RespuestaSalir>({ ok: true });
    })
    .get("/api/auth/yo", async ({ request }) => {
      const usuario = await guardias.requerirUsuario(request);
      return respuestaContrato<RespuestaAuth>({
        usuario: {
          id: usuario.id,
          nombre: usuario.nombre,
          rol: usuario.rol,
        },
      });
    });
}
