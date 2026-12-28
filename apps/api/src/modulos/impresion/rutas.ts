import {
  LIMITES_CONTRATO,
  type RespuestaReportarComanda,
  type RespuestaReportarPruebaImpresion,
  type RespuestaSiguienteComanda,
  type RespuestaSincronizarConector,
  type SolicitudReportarComanda,
  type SolicitudReportarPruebaImpresion,
  type SolicitudSiguienteComanda,
} from "@mesa-pos/contracts";
import { Elysia, t } from "elysia";
import type { GuardiasSeguridad } from "../../compartido/seguridad";
import type { ConfigApp } from "../../config";
import { esquemaBody, respuestaContrato } from "../../http/contratos";
import type { HubTiempoReal } from "../../http/websocket";
import { sincronizarConectorImpresion } from "./configuracion";
import {
  reportarPruebaImpresion,
  type EsperadorPruebasImpresion,
} from "./pruebas";
import { reportarComanda, reservarSiguienteComanda } from "./repositorio";

export function rutasImpresion(
  config: ConfigApp,
  guardias: GuardiasSeguridad,
  hub: HubTiempoReal,
  esperadorPruebas: EsperadorPruebasImpresion,
) {
  return new Elysia()
    .post("/api/impresion/sincronizar", async ({ request }) => {
      guardias.requerirConector(request);
      const { respuesta, cambioEstadoConector, comandasExpiradas } =
        await sincronizarConectorImpresion(config.db, {
          ahora: config.ahora(),
        });
      if (comandasExpiradas > 0) hub.notificar("salon");
      if (cambioEstadoConector || comandasExpiradas > 0) {
        hub.notificar("impresion");
      }
      return respuestaContrato<RespuestaSincronizarConector>(respuesta);
    })
    .post(
      "/api/impresion/pruebas/:id/resultado",
      async ({ params, body, request }) => {
        guardias.requerirConector(request);
        const prueba = await reportarPruebaImpresion(config.db, {
          pruebaId: params.id,
          ok: body.ok,
          mensaje: body.mensaje,
          ahora: config.ahora(),
        });
        esperadorPruebas.notificar(prueba);
        hub.notificar("impresion");
        return respuestaContrato<RespuestaReportarPruebaImpresion>({ prueba });
      },
      {
        body: esquemaBody<SolicitudReportarPruebaImpresion>()(
          t.Object({
            ok: t.Boolean(),
            mensaje: t.String({
              maxLength: LIMITES_CONTRATO.mensajePruebaImpresionMax,
            }),
          }),
        ),
      },
    )
    .post(
      "/api/impresion/siguiente",
      async ({ body, request }) => {
        guardias.requerirConector(request);
        const { comanda, expiradas } = await reservarSiguienteComanda(
          config.db,
          {
            ahora: config.ahora(),
            leaseSegundos: body?.leaseSegundos,
            admiteAnulaciones:
              request.headers.get("x-mesa-anulaciones") === "1",
          },
        );
        if (expiradas > 0) hub.notificar("salon");
        return respuestaContrato<RespuestaSiguienteComanda>({ comanda });
      },
      {
        body: esquemaBody<SolicitudSiguienteComanda>()(
          t.Optional(
            t.Object({
              leaseSegundos: t.Optional(
                t.Integer({
                  minimum: LIMITES_CONTRATO.leaseComandaMinSeg,
                  maximum: LIMITES_CONTRATO.leaseComandaMaxSeg,
                }),
              ),
            }),
          ),
        ),
      },
    )
    .post(
      "/api/impresion/:id/resultado",
      async ({ params, body, request }) => {
        guardias.requerirConector(request);
        const comanda = await reportarComanda(config.db, {
          comandaId: params.id,
          resultado: body.resultado,
          error: body.error,
          ahora: config.ahora(),
        });
        hub.notificar("salon");
        return respuestaContrato<RespuestaReportarComanda>({ comanda });
      },
      {
        body: esquemaBody<SolicitudReportarComanda>()(
          t.Object({
            resultado: t.Union([
              t.Literal("impresa"),
              t.Literal("fallo"),
              t.Literal("incierta"),
            ]),
            error: t.Optional(
              t.String({ maxLength: LIMITES_CONTRATO.errorComandaMax }),
            ),
          }),
        ),
      },
    );
}
