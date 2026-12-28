import type { Configuracion, RespuestaSalud } from "@mesa-pos/contracts";
import { Elysia } from "elysia";
import { ErrorApi } from "./compartido/errores";
import {
  crearGuardiasSeguridad,
  verificarOrigen,
  verificarOrigenEscritura,
} from "./compartido/seguridad";
import { resolverConfigApp, type OpcionesApp } from "./config";
import { respuestaContrato } from "./http/contratos";
import { formatearErrorHttp } from "./http/errores";
import { crearServidorEstatico } from "./http/estaticos";
import { crearHubTiempoReal } from "./http/websocket";
import { obtenerConfiguracion, rutasAdmin } from "./modulos/admin";
import { rutasAuth, type UsuarioSesion } from "./modulos/auth";
import {
  crearEsperadorPruebasImpresion,
  rutasImpresion,
} from "./modulos/impresion";
import { rutasSalon } from "./modulos/salon";

export type { OpcionesApp };

export function crearApp(opciones: OpcionesApp) {
  const config = resolverConfigApp(opciones);
  const guardias = crearGuardiasSeguridad(config);
  const hub = crearHubTiempoReal();
  const esperadorPruebas = crearEsperadorPruebasImpresion();
  const servirEstatico = crearServidorEstatico(config.distRoot);
  const sesionesWs = new WeakMap<
    Request,
    { usuario: UsuarioSesion; versionRevocacion: number }
  >();

  return new Elysia()
    .onError({ as: "global" }, ({ code, error, set, request }) =>
      formatearErrorHttp(code, error, set, { request }),
    )
    .onBeforeHandle({ as: "global" }, ({ request }) => {
      verificarOrigenEscritura(request, config.origenesPermitidos);
    })
    .get("/api/salud", () => respuestaContrato<RespuestaSalud>({ ok: true }))
    .get("/api/configuracion", async () =>
      respuestaContrato<Configuracion>(
        await obtenerConfiguracion(config.db, config.zonaHoraria),
      ),
    )
    .use(rutasAuth(config, guardias))
    .use(rutasSalon(config, guardias, hub))
    .use(rutasAdmin(config, guardias, hub, esperadorPruebas))
    .use(rutasImpresion(config, guardias, hub, esperadorPruebas))
    .ws("/ws", {
      async beforeHandle({ request }) {
        // Elysia puede invocar beforeHandle más de una vez para el mismo Request al actualizar a WS.
        const existente = sesionesWs.get(request);
        if (existente) {
          if (
            hub.fueRevocadoDesde(
              existente.usuario.id,
              existente.versionRevocacion,
            )
          ) {
            sesionesWs.delete(request);
            throw new ErrorApi(
              401,
              "Sesión inválida o expirada",
              "NO_AUTENTICADO",
            );
          }
          return;
        }
        verificarOrigen(request, config.origenesPermitidos);
        const versionRevocacion = hub.versionRevocacion();
        const usuario = await guardias.requerirUsuario(request);
        if (hub.fueRevocadoDesde(usuario.id, versionRevocacion)) {
          throw new ErrorApi(
            401,
            "Sesión inválida o expirada",
            "NO_AUTENTICADO",
          );
        }
        sesionesWs.set(request, { usuario, versionRevocacion });
      },
      open(ws) {
        const sesion = sesionesWs.get(ws.data.request);
        sesionesWs.delete(ws.data.request);
        if (!sesion) {
          ws.close();
          return;
        }
        const registrado = hub.registrar(
          ws.id,
          {
            usuarioId: sesion.usuario.id,
            enviar: (msg) => ws.send(msg),
            cerrar: () => ws.close(),
          },
          sesion.versionRevocacion,
        );
        if (!registrado) {
          ws.close();
        }
      },
      close(ws) {
        hub.eliminar(ws.id);
      },
    })
    .get("/", ({ request, set }) => servirEstatico(request, set))
    .get("/*", ({ request, set }) => servirEstatico(request, set));
}
