import { describe, expect, test } from "bun:test";
import { ErrorApi, type MesaSalon } from "../src/api/cliente";
import type { BorradorMesa } from "../src/shared/lib/borradores";
import {
  claveAnulacionPedido,
  claveEntregaPedido,
  ejecutarAnulacionPedido,
  ejecutarEntregaPedido,
  ejecutarEnvioRonda,
  ESTADO_RONDA_VACIO,
  evaluarEstadoRonda,
  MENSAJE_ENVIO_SIN_CONEXION,
  puedeAnularPedidos,
  type AnulacionObjetivo,
  type EstadoPedido,
  type EstadoRonda,
} from "../src/features/pedidos";

function mesaEjemplo(parcial: Partial<MesaSalon> = {}): MesaSalon {
  return {
    mesaId: "m-1",
    numero: 4,
    nombre: "Terraza",
    cuentaId: "c-1",
    version: 2,
    estado: "por_entregar",
    pendientes: 1,
    total: 5000,
    abiertaEn: "2026-12-23T12:00:00.000Z",
    esperaDesde: "2026-12-23T12:05:00.000Z",
    ...parcial,
  };
}

function crearEstadoPedidoMock(
  mesa: MesaSalon | null,
  borradorInicial: BorradorMesa | null,
  bloqueado = false,
) {
  let borrador = borradorInicial;
  const setBorrador: EstadoPedido["setBorrador"] = (accion) => {
    borrador = typeof accion === "function" ? accion(borrador) : accion;
  };
  const lineasBorrador = Object.values(borrador?.lineas ?? {}).map((l) => ({
    ...l,
    nombre: l.nombre ?? "Café",
    precio: l.precio ?? 2500,
    disponible: true,
    modificado: false,
  }));

  return {
    get borradorActual() {
      return borrador;
    },
    pedido: {
      origen: mesa,
      borrador,
      setBorrador,
      lineasBorrador,
      bloqueado,
    } satisfies Pick<
      EstadoPedido,
      "origen" | "borrador" | "setBorrador" | "lineasBorrador" | "bloqueado"
    >,
  };
}

describe("features/pedidos: envío de ronda", () => {
  test("envía líneas con clave y precio visto, limpia borrador y refresca salón", async () => {
    const mesa = mesaEjemplo();
    const borrador: BorradorMesa = {
      clave: "clave-ronda-1",
      cuentaId: "c-1",
      lineas: {
        p1: {
          productoId: "p1",
          cantidad: 2,
          nota: "  sin azúcar  ",
          nombre: "Café",
          precio: 2500,
        },
        p2: {
          productoId: "p2",
          cantidad: 1,
          nota: "   ",
          nombre: "Té",
          precio: 1500,
        },
      },
    };
    const estado = crearEstadoPedidoMock(mesa, borrador);
    const llamadasEnvio: unknown[] = [];
    const borradoresLimpiados: [string, string][] = [];
    let refrescos = 0;
    let exitos = 0;

    const res = await ejecutarEnvioRonda(
      {
        usuarioId: "u-mesero",
        mesa,
        pedido: estado.pedido,
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {
          throw new Error("No debía cerrar sesión");
        },
        alExito: () => {
          exitos += 1;
        },
      },
      {
        enviarPedido: async (mesaId, body) => {
          llamadasEnvio.push({ mesaId, body });
          return {
            cuentaId: "c-1",
            pedidoId: "ped-1",
            version: 3,
            resumen: { estado: "por_entregar", pendientes: 2, total: 11500 },
          };
        },
        limpiarBorrador: (u, m) => {
          borradoresLimpiados.push([u, m]);
        },
      },
    );

    expect(res).toEqual({ estado: "enviado", mesa });
    expect(llamadasEnvio).toEqual([
      {
        mesaId: "m-1",
        body: {
          clave: "clave-ronda-1",
          cuentaId: "c-1",
          version: 2,
          lineas: [
            {
              productoId: "p1",
              cantidad: 2,
              nota: "sin azúcar",
              precioVisto: 2500,
            },
            {
              productoId: "p2",
              cantidad: 1,
              nota: undefined,
              precioVisto: 1500,
            },
          ],
        },
      },
    ]);
    expect(borradoresLimpiados).toEqual([["u-mesero", "m-1"]]);
    expect(estado.borradorActual).toBeNull();
    expect(refrescos).toBe(1);
    expect(exitos).toBe(1);
  });

  test("omite envío cuando el pedido está bloqueado o vacío", async () => {
    const mesa = mesaEjemplo();
    const estado = crearEstadoPedidoMock(
      mesa,
      {
        clave: "clave-bloqueada",
        cuentaId: "c-1",
        lineas: {
          p1: { productoId: "p1", cantidad: 1, nota: "", precio: 2000 },
        },
      },
      true,
    );
    let llamado = false;

    const res = await ejecutarEnvioRonda(
      {
        usuarioId: "u-1",
        mesa,
        pedido: estado.pedido,
        refrescarSalon: () => {},
        alSalir: () => {},
      },
      {
        enviarPedido: async () => {
          llamado = true;
          throw new Error("no llamar");
        },
      },
    );

    expect(res).toEqual({ estado: "omitido" });
    expect(llamado).toBe(false);
  });

  test("ante SIN_CONEXION conserva borrador y clave de reintento sin refrescar caché", async () => {
    const mesa = mesaEjemplo();
    const borrador: BorradorMesa = {
      clave: "clave-idempotente-offline",
      cuentaId: "c-1",
      lineas: {
        p1: { productoId: "p1", cantidad: 1, nota: "", precio: 2500 },
      },
    };
    const estado = crearEstadoPedidoMock(mesa, borrador);
    let refrescos = 0;
    let limpiado = false;

    const res = await ejecutarEnvioRonda(
      {
        usuarioId: "u-1",
        mesa,
        pedido: estado.pedido,
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
      },
      {
        enviarPedido: async () => {
          throw new ErrorApi(0, "Sin conexión con el servidor", "SIN_CONEXION");
        },
        limpiarBorrador: () => {
          limpiado = true;
        },
      },
    );

    expect(res).toEqual({
      estado: "error",
      mensaje: MENSAJE_ENVIO_SIN_CONEXION,
    });
    expect(estado.borradorActual?.clave).toBe("clave-idempotente-offline");
    expect(limpiado).toBe(false);
    expect(refrescos).toBe(0);
  });

  test("ante conflicto 409 rota la clave de reintento, persiste borrador y refresca salón", async () => {
    const mesa = mesaEjemplo({ cuentaId: "c-nueva" });
    const borrador: BorradorMesa = {
      clave: "clave-vieja",
      cuentaId: "c-1",
      lineas: {
        p1: { productoId: "p1", cantidad: 1, nota: "", precio: 2500 },
      },
    };
    const estado = crearEstadoPedidoMock(mesa, borrador);
    const guardados: { u: string; m: string; b: BorradorMesa }[] = [];
    let refrescos = 0;

    const res = await ejecutarEnvioRonda(
      {
        usuarioId: "u-1",
        mesa,
        pedido: estado.pedido,
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
      },
      {
        enviarPedido: async () => {
          throw new ErrorApi(409, "Cambió el precio del producto");
        },
        generarClave: () => "clave-nueva-409",
        guardarBorrador: (u, m, b) => {
          guardados.push({ u, m, b });
        },
      },
    );

    expect(res).toEqual({
      estado: "error",
      mensaje:
        "Cambió el precio del producto. Actualizamos los datos de la mesa para que revises antes de reenviar.",
    });
    expect(refrescos).toBe(1);
    expect(estado.borradorActual?.clave).toBe("clave-nueva-409");
    expect(estado.borradorActual?.cuentaId).toBe("c-nueva");
    expect(guardados).toEqual([
      {
        u: "u-1",
        m: "m-1",
        b: {
          ...borrador,
          cuentaId: "c-nueva",
          clave: "clave-nueva-409",
        },
      },
    ]);
  });

  test("ante 401 cierra sesión sin borrar el borrador", async () => {
    const mesa = mesaEjemplo();
    const borrador: BorradorMesa = {
      clave: "clave-401",
      cuentaId: "c-1",
      lineas: {
        p1: { productoId: "p1", cantidad: 1, nota: "", precio: 2500 },
      },
    };
    const estado = crearEstadoPedidoMock(mesa, borrador);
    let salidas = 0;
    let refrescos = 0;

    const res = await ejecutarEnvioRonda(
      {
        usuarioId: "u-1",
        mesa,
        pedido: estado.pedido,
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {
          salidas += 1;
        },
      },
      {
        enviarPedido: async () => {
          throw new ErrorApi(401, "Sesión expirada");
        },
      },
    );

    expect(res).toEqual({ estado: "no_autorizado" });
    expect(salidas).toBe(1);
    expect(refrescos).toBe(0);
    expect(estado.borradorActual?.clave).toBe("clave-401");
  });
});

describe("features/pedidos: entrega y anulación", () => {
  test("entrega usa clave determinista por pedido y versión y refresca salón", async () => {
    const llamadas: unknown[] = [];
    let refrescos = 0;

    const res = await ejecutarEntregaPedido(
      {
        objetivo: {
          pedidoId: "ped-9",
          version: 4,
          mesaNumero: 7,
          mesaNombre: "Patio",
        },
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
      },
      {
        entregarPedido: async (id, body) => {
          llamadas.push({ id, body });
          return {
            cuentaId: "c-9",
            pedidoId: id,
            version: body.version + 1,
            resumen: { estado: "por_cobrar", pendientes: 0, total: 5000 },
          };
        },
      },
    );

    expect(claveEntregaPedido("ped-9", 4)).toBe("entregar:ped-9:4");
    expect(llamadas).toEqual([
      {
        id: "ped-9",
        body: { clave: "entregar:ped-9:4", version: 4 },
      },
    ]);
    expect(res.estado).toBe("entregado");
    expect(refrescos).toBe(1);
  });

  test("anulación respeta permiso por rol (solo mesero) y detecta mesa libre", async () => {
    const objetivo: AnulacionObjetivo = {
      pedidoId: "ped-5",
      lineas: [
        {
          lineaId: "l1",
          productoId: "p1",
          nombre: "Hamburguesa",
          cantidad: 2,
          precio: 2000,
        },
      ],
      numero: 2,
      mesaNumero: 3,
      mesaNombre: null,
      version: 1,
      importe: 4000,
    };
    let llamadoAdmin = false;

    expect(puedeAnularPedidos("administrador")).toBe(false);
    expect(puedeAnularPedidos("mesero")).toBe(true);

    const resAdmin = await ejecutarAnulacionPedido(
      {
        rol: "administrador",
        objetivo,
        refrescarSalon: () => {},
        alSalir: () => {},
      },
      {
        anularPedido: async (id, body) => {
          llamadoAdmin = true;
          return {
            cuentaId: "c-5",
            pedidoId: id,
            version: body.version + 1,
            resumen: { estado: "libre", pendientes: 0, total: 0 },
          };
        },
      },
    );
    expect(resAdmin).toEqual({ estado: "sin_permiso" });
    expect(llamadoAdmin).toBe(false);

    const llamadasMesero: unknown[] = [];
    let refrescos = 0;
    const resMesero = await ejecutarAnulacionPedido(
      {
        rol: "mesero",
        objetivo,
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
      },
      {
        anularPedido: async (id, body) => {
          llamadasMesero.push({ id, body });
          return {
            cuentaId: "c-5",
            pedidoId: id,
            version: body.version + 1,
            resumen: { estado: "libre", pendientes: 0, total: 0 },
          };
        },
      },
    );

    expect(claveAnulacionPedido("ped-5", 1)).toBe("anular:ped-5:1");
    expect(llamadasMesero).toEqual([
      {
        id: "ped-5",
        body: { clave: "anular:ped-5:1", version: 1 },
      },
    ]);
    expect(resMesero).toEqual({
      estado: "anulado",
      objetivo,
      mesaQuedoLibre: true,
    });
    expect(refrescos).toBe(1);

    const llamadasParcial: unknown[] = [];
    const resParcial = await ejecutarAnulacionPedido(
      {
        rol: "mesero",
        objetivo,
        seleccion: [{ lineaId: "l1", cantidad: 1 }],
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
      },
      {
        anularPedido: async (id, body) => {
          llamadasParcial.push({ id, body });
          return {
            cuentaId: "c-5",
            pedidoId: id,
            version: body.version + 1,
            resumen: { estado: "por_entregar", pendientes: 1, total: 2000 },
          };
        },
      },
    );
    expect(llamadasParcial).toEqual([
      {
        id: "ped-5",
        body: {
          clave: "anular:ped-5:1",
          version: 1,
          lineas: [{ lineaId: "l1", cantidad: 1 }],
        },
      },
    ]);
    expect(resParcial).toEqual({
      estado: "anulado",
      objetivo,
      mesaQuedoLibre: false,
    });
    expect(refrescos).toBe(2);
  });
});

describe("features/pedidos: preservación de estado de ronda entre vistas", () => {
  test("conserva snapshot original y selección al remontar entre escritorio y móvil sin marcar cambios falsos", () => {
    const mesa = mesaEjemplo({
      cuentaId: null,
      version: 0,
      estado: "libre",
      total: 0,
    });
    const productos = [
      { id: "cafe", nombre: "Café espresso", precio: 2200, activo: true },
    ];
    const ronda: EstadoRonda = {
      origen: mesa,
      borrador: {
        clave: "clave-responsive-1",
        cuentaId: null,
        lineas: {
          cafe: {
            productoId: "cafe",
            cantidad: 1,
            nota: "sin azúcar",
            nombre: "Café espresso",
            precio: 2200,
          },
        },
      },
    };

    const sinSnapshot = evaluarEstadoRonda(ESTADO_RONDA_VACIO, mesa, productos);
    expect(sinSnapshot.cuentaCambio).toBe(true);
    expect(sinSnapshot.bloqueado).toBe(true);

    const preservado = evaluarEstadoRonda(ronda, mesa, productos);
    expect(preservado.cuentaCambio).toBe(false);
    expect(preservado.catalogoCambio).toBe(false);
    expect(preservado.bloqueado).toBe(false);
    expect(preservado.totalBorrador).toBe(2200);
    expect(preservado.lineasBorrador).toHaveLength(1);
    expect(preservado.lineasBorrador[0]?.nota).toBe("sin azúcar");

    const mesaCambiada = mesaEjemplo({
      cuentaId: "c-nueva",
      version: 1,
      estado: "por_entregar",
      total: 4000,
    });
    const conCambioCuenta = evaluarEstadoRonda(ronda, mesaCambiada, productos);
    expect(conCambioCuenta.cuentaCambio).toBe(true);
    expect(conCambioCuenta.bloqueado).toBe(true);

    const conCambioPrecio = evaluarEstadoRonda(ronda, mesa, [
      { id: "cafe", nombre: "Café espresso", precio: 2500, activo: true },
    ]);
    expect(conCambioPrecio.cuentaCambio).toBe(false);
    expect(conCambioPrecio.catalogoCambio).toBe(true);
    expect(conCambioPrecio.bloqueado).toBe(true);
  });
});
