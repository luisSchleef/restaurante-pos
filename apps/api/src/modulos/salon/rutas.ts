import {
  LIMITES_CONTRATO,
  type RespuestaCobrarCuenta,
  type RespuestaCuentaDetalle,
  type RespuestaEnviarPedido,
  type RespuestaMesasSalon,
  type RespuestaPedidosPendientes,
  type RespuestaProductos,
  type RespuestaResolverPedido,
  type SolicitudCobrarCuenta,
  type SolicitudEnviarPedido,
  type SolicitudAnularPedido,
  type SolicitudResolverPedido,
} from "@mesa-pos/contracts";
import { Elysia, t } from "elysia";
import { ErrorApi } from "../../compartido/errores";
import type { GuardiasSeguridad } from "../../compartido/seguridad";
import type { ConfigApp } from "../../config";
import { esquemaBody, respuestaContrato } from "../../http/contratos";
import type { HubTiempoReal } from "../../http/websocket";
import { listarProductos } from "../admin";
import { cobrarCuenta, enviarPedido, resolverPedido } from "./comandos";
import {
  listarAlertasAnulacion,
  listarPendientes,
  listarSalon,
  obtenerCuenta,
} from "./consultas";

export function rutasSalon(
  config: ConfigApp,
  guardias: GuardiasSeguridad,
  hub: HubTiempoReal,
) {
  return new Elysia()
    .get("/api/mesas", async ({ request }) => {
      await guardias.requerirUsuario(request);
      const [mesas, alertasAnulacion] = await Promise.all([
        listarSalon(config.db),
        listarAlertasAnulacion(config.db, config.ahora()),
      ]);
      return respuestaContrato<RespuestaMesasSalon>({
        mesas,
        alertasAnulacion,
      });
    })
    .get("/api/pedidos/pendientes", async ({ request }) => {
      await guardias.requerirUsuario(request);
      return respuestaContrato<RespuestaPedidosPendientes>({
        pedidos: await listarPendientes(config.db, config.ahora()),
      });
    })
    .get("/api/productos", async ({ request }) => {
      await guardias.requerirUsuario(request);
      return respuestaContrato<RespuestaProductos>({
        productos: await listarProductos(config.db, true),
      });
    })
    .get("/api/cuentas/:id", async ({ params, request }) => {
      await guardias.requerirUsuario(request);
      const cuenta = await obtenerCuenta(config.db, params.id, config.ahora());
      if (!cuenta) throw new ErrorApi(404, "Cuenta no encontrada");
      return respuestaContrato<RespuestaCuentaDetalle>({ cuenta });
    })
    .post(
      "/api/mesas/:id/pedidos",
      async ({ params, body, request, set }) => {
        const actor = await guardias.requerirUsuario(request);
        const resultado = await enviarPedido(config.db, {
          actor: { id: actor.id, rol: actor.rol },
          clave: body.clave,
          mesaId: params.id,
          cuentaEsperadaId: body.cuentaId,
          versionVista: body.version,
          lineas: body.lineas,
          ahora: config.ahora(),
        });
        hub.notificar("salon");
        set.status = 201;
        return respuestaContrato<RespuestaEnviarPedido>(resultado);
      },
      {
        body: esquemaBody<SolicitudEnviarPedido>()(
          t.Object({
            clave: t.String({ minLength: 1 }),
            cuentaId: t.Nullable(t.String()),
            version: t.Integer({ minimum: 0 }),
            lineas: t.Array(
              t.Object({
                productoId: t.String({ minLength: 1 }),
                cantidad: t.Integer({
                  minimum: 1,
                  maximum: LIMITES_CONTRATO.cantidadMax,
                }),
                nota: t.Optional(
                  t.String({ maxLength: LIMITES_CONTRATO.notaMax }),
                ),
                precioVisto: t.Optional(
                  t.Integer({
                    minimum: 1,
                    maximum: LIMITES_CONTRATO.precioMax,
                  }),
                ),
              }),
              { minItems: 1 },
            ),
          }),
        ),
      },
    )
    .post(
      "/api/pedidos/:id/entregar",
      async ({ params, body, request }) => {
        const actor = await guardias.requerirUsuario(request);
        const resultado = await resolverPedido(config.db, {
          actor: { id: actor.id, rol: actor.rol },
          clave: body.clave,
          pedidoId: params.id,
          tipo: "entregar",
          versionVista: body.version,
          ahora: config.ahora(),
        });
        hub.notificar("salon");
        return respuestaContrato<RespuestaResolverPedido>(resultado);
      },
      {
        body: esquemaBody<SolicitudResolverPedido>()(
          t.Object({
            clave: t.String({ minLength: 1 }),
            version: t.Integer({ minimum: 0 }),
          }),
        ),
      },
    )
    .post(
      "/api/pedidos/:id/anular",
      async ({ params, body, request }) => {
        const actor = await guardias.requerirRol(request, "mesero");
        const resultado = await resolverPedido(config.db, {
          actor: { id: actor.id, rol: actor.rol },
          clave: body.clave,
          pedidoId: params.id,
          tipo: "anular",
          lineas: body.lineas,
          versionVista: body.version,
          ahora: config.ahora(),
        });
        hub.notificar("salon");
        return respuestaContrato<RespuestaResolverPedido>(resultado);
      },
      {
        body: esquemaBody<SolicitudAnularPedido>()(
          t.Object({
            clave: t.String({ minLength: 1 }),
            version: t.Integer({ minimum: 0 }),
            lineas: t.Optional(
              t.Array(
                t.Object({
                  lineaId: t.String({ format: "uuid" }),
                  cantidad: t.Integer({
                    minimum: 1,
                    maximum: LIMITES_CONTRATO.cantidadMax,
                  }),
                }),
                { minItems: 1 },
              ),
            ),
          }),
        ),
      },
    )
    .post(
      "/api/cuentas/:id/pagos",
      async ({ params, body, request, set }) => {
        const actor = await guardias.requerirUsuario(request);
        const resultado = await cobrarCuenta(config.db, {
          actor: { id: actor.id, rol: actor.rol },
          clave: body.clave,
          cuentaId: params.id,
          versionVista: body.version,
          medio: body.medio,
          importe: body.importe,
          ahora: config.ahora(),
        });
        hub.notificar("salon");
        hub.notificar("ventas");
        set.status = 201;
        return respuestaContrato<RespuestaCobrarCuenta>(resultado);
      },
      {
        body: esquemaBody<SolicitudCobrarCuenta>()(
          t.Object({
            clave: t.String({ minLength: 1 }),
            version: t.Integer({ minimum: 0 }),
            medio: t.Union([
              t.Literal("efectivo"),
              t.Literal("debito"),
              t.Literal("transferencia"),
            ]),
            importe: t.Integer({
              minimum: 1,
              maximum: LIMITES_CONTRATO.importeMax,
            }),
          }),
        ),
      },
    );
}
