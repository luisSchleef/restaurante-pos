import {
  LIMITES_CONTRATO,
  type ReporteVentas,
  type RespuestaActualizarConfiguracion,
  type RespuestaCambiarClaveAdmin,
  type RespuestaErrorApi,
  type RespuestaEstadoImpresionAdmin,
  type RespuestaMesaAdmin,
  type RespuestaMesasAdmin,
  type RespuestaMeseroAdmin,
  type RespuestaMeserosAdmin,
  type RespuestaProducto,
  type RespuestaProductos,
  type RespuestaPruebaImpresionAdmin,
  type RespuestaReimprimirPedido,
  type RespuestaVerificarComanda,
  type SolicitudActualizarConfiguracion,
  type SolicitudActualizarImpresion,
  type SolicitudCambiarClaveAdmin,
  type SolicitudCambiarPinMesero,
  type SolicitudCrearMesa,
  type SolicitudCrearMesero,
  type SolicitudCrearProducto,
  type SolicitudEditarMesa,
  type SolicitudEditarMesero,
  type SolicitudEditarProducto,
} from "@mesa-pos/contracts";
import { Elysia, t } from "elysia";
import type { GuardiasSeguridad } from "../../compartido/seguridad";
import { hoyEnZona, type ConfigApp } from "../../config";
import { esquemaBody, respuestaContrato } from "../../http/contratos";
import type { HubTiempoReal } from "../../http/websocket";
import { serializarCookieSesion } from "../auth";
import {
  actualizarConfiguracionImpresion,
  autorizarReimpresion,
  iniciarPruebaImpresion,
  obtenerEstadoImpresionAdmin,
  resolverAnulacionIncierta,
  type EsperadorPruebasImpresion,
} from "../impresion";
import {
  actualizarConfiguracion,
  actualizarMesa,
  actualizarMesero,
  cambiarClaveAdmin,
  cambiarPinMesero,
  consultarVentasPorFecha,
  crearMesa,
  crearMesero,
  crearProducto,
  editarProducto,
  listarMesasAdmin,
  listarMeseros,
  listarProductos,
  validarCambioClaveAdmin,
} from "./repositorio";

export function rutasAdmin(
  config: ConfigApp,
  guardias: GuardiasSeguridad,
  hub: HubTiempoReal,
  esperadorPruebas: EsperadorPruebasImpresion,
) {
  const colasCambioClave = new Map<string, Promise<unknown>>();

  function enColaCambioClave<T>(
    clave: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const previa = colasCambioClave.get(clave) ?? Promise.resolve();
    const ejecucion = previa.then(fn);
    const limpieza = ejecucion
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => {
        if (colasCambioClave.get(clave) === limpieza) {
          colasCambioClave.delete(clave);
        }
      });
    colasCambioClave.set(clave, limpieza);
    return ejecucion;
  }

  return new Elysia()
    .get("/api/ventas", async ({ query, request }) => {
      await guardias.requerirRol(request, "administrador");
      const fecha =
        typeof query.fecha === "string" && query.fecha
          ? query.fecha
          : hoyEnZona(config.ahora(), config.zonaHoraria);
      return respuestaContrato<ReporteVentas>(
        await consultarVentasPorFecha(config.db, fecha, config.zonaHoraria),
      );
    })
    .get("/api/admin/productos", async ({ request }) => {
      await guardias.requerirRol(request, "administrador");
      return respuestaContrato<RespuestaProductos>({
        productos: await listarProductos(config.db, false),
      });
    })
    .post(
      "/api/admin/productos",
      async ({ body, request, set }) => {
        await guardias.requerirRol(request, "administrador");
        const producto = await crearProducto(config.db, body);
        hub.notificar("catalogo");
        set.status = 201;
        return respuestaContrato<RespuestaProducto>({ producto });
      },
      {
        body: esquemaBody<SolicitudCrearProducto>()(
          t.Object({
            nombre: t.String({
              minLength: 1,
              maxLength: LIMITES_CONTRATO.nombreProductoMax,
            }),
            precio: t.Integer({
              minimum: 1,
              maximum: LIMITES_CONTRATO.precioMax,
            }),
          }),
        ),
      },
    )
    .patch(
      "/api/admin/productos/:id",
      async ({ params, body, request }) => {
        await guardias.requerirRol(request, "administrador");
        const producto = await editarProducto(config.db, params.id, body);
        hub.notificar("catalogo");
        return respuestaContrato<RespuestaProducto>({ producto });
      },
      {
        body: esquemaBody<SolicitudEditarProducto>()(
          t.Object({
            nombre: t.Optional(
              t.String({
                minLength: 1,
                maxLength: LIMITES_CONTRATO.nombreProductoMax,
              }),
            ),
            precio: t.Optional(
              t.Integer({
                minimum: 1,
                maximum: LIMITES_CONTRATO.precioMax,
              }),
            ),
            activo: t.Optional(t.Boolean()),
          }),
        ),
      },
    )
    .get("/api/admin/mesas", async ({ request }) => {
      await guardias.requerirRol(request, "administrador");
      return respuestaContrato<RespuestaMesasAdmin>({
        mesas: await listarMesasAdmin(config.db),
      });
    })
    .post(
      "/api/admin/mesas",
      async ({ body, request, set }) => {
        await guardias.requerirRol(request, "administrador");
        const mesa = await crearMesa(config.db, body.numero, body.nombre);
        hub.notificar("salon");
        set.status = 201;
        return respuestaContrato<RespuestaMesaAdmin>({ mesa });
      },
      {
        body: esquemaBody<SolicitudCrearMesa>()(
          t.Object({
            numero: t.Integer({
              minimum: 1,
              maximum: LIMITES_CONTRATO.mesaNumeroMax,
            }),
            nombre: t.Optional(
              t.Nullable(
                t.String({ maxLength: LIMITES_CONTRATO.nombreMesaMax }),
              ),
            ),
          }),
        ),
      },
    )
    .patch(
      "/api/admin/mesas/:id",
      async ({ params, body, request }) => {
        await guardias.requerirRol(request, "administrador");
        const mesa = await actualizarMesa(config.db, params.id, body);
        hub.notificar("salon");
        if (body.nombre !== undefined) hub.notificar("ventas");
        return respuestaContrato<RespuestaMesaAdmin>({ mesa });
      },
      {
        body: esquemaBody<SolicitudEditarMesa>()(
          t.Object({
            activa: t.Optional(t.Boolean()),
            nombre: t.Optional(
              t.Nullable(
                t.String({ maxLength: LIMITES_CONTRATO.nombreMesaMax }),
              ),
            ),
          }),
        ),
      },
    )
    .get("/api/admin/meseros", async ({ request }) => {
      await guardias.requerirRol(request, "administrador");
      return respuestaContrato<RespuestaMeserosAdmin>({
        meseros: await listarMeseros(config.db),
      });
    })
    .post(
      "/api/admin/meseros",
      async ({ body, request, set }) => {
        await guardias.requerirRol(request, "administrador");
        const mesero = await crearMesero(config.db, body, config.pinPepper);
        set.status = 201;
        return respuestaContrato<RespuestaMeseroAdmin>({ mesero });
      },
      {
        body: esquemaBody<SolicitudCrearMesero>()(
          t.Object({
            nombre: t.String({
              minLength: 1,
              maxLength: LIMITES_CONTRATO.nombreMeseroMax,
            }),
            pin: t.String({
              minLength: LIMITES_CONTRATO.pinLongitud,
              maxLength: LIMITES_CONTRATO.pinLongitud,
            }),
          }),
        ),
      },
    )
    .patch(
      "/api/admin/meseros/:id/pin",
      async ({ params, body, request }) => {
        await guardias.requerirRol(request, "administrador");
        const mesero = await cambiarPinMesero(
          config.db,
          params.id,
          body.pin,
          config.ahora(),
          config.pinPepper,
        );
        hub.desconectarUsuario(params.id);
        return respuestaContrato<RespuestaMeseroAdmin>({ mesero });
      },
      {
        body: esquemaBody<SolicitudCambiarPinMesero>()(
          t.Object({
            pin: t.String({
              minLength: LIMITES_CONTRATO.pinLongitud,
              maxLength: LIMITES_CONTRATO.pinLongitud,
            }),
          }),
        ),
      },
    )
    .patch(
      "/api/admin/meseros/:id",
      async ({ params, body, request }) => {
        await guardias.requerirRol(request, "administrador");
        const mesero = await actualizarMesero(
          config.db,
          params.id,
          body,
          config.ahora(),
        );
        if (body.activo === false) hub.desconectarUsuario(params.id);
        if (body.nombre !== undefined) {
          hub.notificar("salon");
          hub.notificar("ventas");
        }
        return respuestaContrato<RespuestaMeseroAdmin>({ mesero });
      },
      {
        body: esquemaBody<SolicitudEditarMesero>()(
          t.Object({
            activo: t.Optional(t.Boolean()),
            nombre: t.Optional(
              t.String({
                minLength: 1,
                maxLength: LIMITES_CONTRATO.nombreMeseroMax,
              }),
            ),
          }),
        ),
      },
    )
    .post("/api/admin/pedidos/:id/reimprimir", async ({ params, request }) => {
      await guardias.requerirRol(request, "administrador");
      const comanda = await autorizarReimpresion(config.db, {
        pedidoId: params.id,
        ahora: config.ahora(),
      });
      hub.notificar("salon");
      return respuestaContrato<RespuestaReimprimirPedido>({ comanda });
    })
    .post("/api/admin/comandas/:id/reimprimir", async ({ params, request }) => {
      await guardias.requerirRol(request, "administrador");
      const comanda = await autorizarReimpresion(config.db, {
        comandaId: params.id,
        ahora: config.ahora(),
      });
      hub.notificar("salon");
      return respuestaContrato<RespuestaReimprimirPedido>({ comanda });
    })
    .post("/api/admin/comandas/:id/verificar", async ({ params, request }) => {
      await guardias.requerirRol(request, "administrador");
      const comanda = await resolverAnulacionIncierta(config.db, {
        comandaId: params.id,
        ahora: config.ahora(),
      });
      hub.notificar("salon");
      return respuestaContrato<RespuestaVerificarComanda>({ comanda });
    })
    .get("/api/admin/impresion", async ({ request }) => {
      await guardias.requerirRol(request, "administrador");
      return respuestaContrato<RespuestaEstadoImpresionAdmin>(
        await obtenerEstadoImpresionAdmin(config.db, {
          ahora: config.ahora(),
          politicaDestino: config.politicaDestinoImpresion,
        }),
      );
    })
    .patch(
      "/api/admin/impresion",
      async ({ body, request }) => {
        await guardias.requerirRol(request, "administrador");
        await actualizarConfiguracionImpresion(config.db, body, {
          ahora: config.ahora(),
          politicaDestino: config.politicaDestinoImpresion,
        });
        hub.notificar("impresion");
        return respuestaContrato<RespuestaEstadoImpresionAdmin>(
          await obtenerEstadoImpresionAdmin(config.db, {
            ahora: config.ahora(),
            politicaDestino: config.politicaDestinoImpresion,
          }),
        );
      },
      {
        body: esquemaBody<SolicitudActualizarImpresion>()(
          t.Object({
            nombre: t.String({
              minLength: 1,
              maxLength: LIMITES_CONTRATO.nombreImpresoraMax,
            }),
            host: t.Nullable(t.String({ maxLength: 64 })),
            puerto: t.Integer({
              minimum: LIMITES_CONTRATO.puertoTcpMin,
              maximum: LIMITES_CONTRATO.puertoTcpMax,
            }),
            papel: t.Union([t.Literal(58), t.Literal(80)]),
            activa: t.Boolean(),
          }),
        ),
      },
    )
    .post("/api/admin/impresion/probar-conexion", async ({ request }) => {
      await guardias.requerirRol(request, "administrador");
      const creada = await iniciarPruebaImpresion(config.db, {
        tipo: "conexion",
        ahora: config.ahora(),
        timeoutMs: config.timeoutPruebaImpresionMs,
        politicaDestino: config.politicaDestinoImpresion,
      });
      const prueba = await esperadorPruebas.esperar(
        config.db,
        creada.id,
        config.timeoutPruebaImpresionMs,
        config.ahora,
      );
      hub.notificar("impresion");
      return respuestaContrato<RespuestaPruebaImpresionAdmin>({ prueba });
    })
    .post("/api/admin/impresion/ticket-prueba", async ({ request }) => {
      await guardias.requerirRol(request, "administrador");
      const creada = await iniciarPruebaImpresion(config.db, {
        tipo: "ticket",
        ahora: config.ahora(),
        timeoutMs: config.timeoutPruebaImpresionMs,
        politicaDestino: config.politicaDestinoImpresion,
      });
      const prueba = await esperadorPruebas.esperar(
        config.db,
        creada.id,
        config.timeoutPruebaImpresionMs,
        config.ahora,
      );
      hub.notificar("impresion");
      return respuestaContrato<RespuestaPruebaImpresionAdmin>({ prueba });
    })
    .patch(
      "/api/admin/configuracion",
      async ({ body, request }) => {
        await guardias.requerirRol(request, "administrador");
        const cfg = await actualizarConfiguracion(
          config.db,
          body,
          config.ahora(),
          config.zonaHoraria,
        );
        hub.notificar("configuracion");
        return respuestaContrato<RespuestaActualizarConfiguracion>({
          configuracion: cfg,
        });
      },
      {
        body: esquemaBody<SolicitudActualizarConfiguracion>()(
          t.Object({
            nombreRestaurante: t.String({
              minLength: 1,
              maxLength: LIMITES_CONTRATO.nombreRestauranteMax,
            }),
          }),
        ),
      },
    )
    .patch(
      "/api/admin/clave",
      async ({ body, request, set }) => {
        const admin = await guardias.requerirRol(request, "administrador");
        validarCambioClaveAdmin(body);

        const claveLimite = `admin_clave:${admin.id}`;
        return enColaCambioClave(claveLimite, async () => {
          const adminVigente = await guardias.requerirRol(
            request,
            "administrador",
          );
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

          const resultado = await cambiarClaveAdmin(
            config.db,
            adminVigente.id,
            body,
            now,
          );
          if (!resultado.ok) {
            const proxEspera = await config.limitador.registrarFallo(
              claveLimite,
              now.getTime(),
            );
            if (proxEspera > 0) {
              set.headers["retry-after"] = String(proxEspera);
            }
            set.status = 400;
            return respuestaContrato<RespuestaErrorApi>({
              error: "La contraseña actual es incorrecta",
              codigo: "CLAVE_ACTUAL_INCORRECTA",
            });
          }

          await config.limitador.limpiar(claveLimite);
          hub.desconectarUsuario(adminVigente.id);
          set.headers["set-cookie"] = serializarCookieSesion("", {
            maxAge: 0,
            secure: guardias.cookieSegura(request),
          });
          return respuestaContrato<RespuestaCambiarClaveAdmin>({ ok: true });
        });
      },
      {
        body: esquemaBody<SolicitudCambiarClaveAdmin>()(
          t.Object({
            claveActual: t.String(),
            claveNueva: t.String(),
          }),
        ),
      },
    );
}
