import { describe, expect, test } from "bun:test";
import { ErrorApi, type MesaSalon } from "../src/api/cliente";
import {
  ejecutarCobroCuenta,
  estaCobroBloqueado,
} from "../src/features/cobros";

function mesaPorCobrar(parcial: Partial<MesaSalon> = {}): MesaSalon {
  return {
    mesaId: "m-2",
    numero: 5,
    nombre: null,
    cuentaId: "c-2",
    version: 3,
    estado: "por_cobrar",
    pendientes: 0,
    total: 12500,
    abiertaEn: "2026-12-23T12:00:00.000Z",
    esperaDesde: null,
    ...parcial,
  };
}

describe("features/cobros: bloqueo, cobro y reintentos", () => {
  test("estaCobroBloqueado bloquea cuando cambia la cuenta, el total, la versión o el estado", () => {
    const origen = mesaPorCobrar();
    expect(estaCobroBloqueado(origen, { ...origen })).toBe(false);
    expect(estaCobroBloqueado(null, origen)).toBe(true);
    expect(estaCobroBloqueado(origen, null)).toBe(true);
    expect(estaCobroBloqueado(origen, { ...origen, version: 4 })).toBe(true);
    expect(estaCobroBloqueado(origen, { ...origen, total: 14000 })).toBe(true);
    expect(
      estaCobroBloqueado(origen, { ...origen, estado: "por_entregar" }),
    ).toBe(true);
    expect(
      estaCobroBloqueado(
        { ...origen, estado: "por_entregar" },
        { ...origen, estado: "por_entregar" },
      ),
    ).toBe(true);
  });

  test("cobra la cuenta, limpia el borrador del usuario y refresca el salón", async () => {
    const mesa = mesaPorCobrar();
    const llamadas: unknown[] = [];
    const limpiados: [string, string][] = [];
    let refrescos = 0;
    let exitoDatos: unknown = null;

    const res = await ejecutarCobroCuenta(
      {
        usuarioId: "u-admin",
        mesaCobro: mesa,
        mesaActual: { ...mesa },
        clave: "clave-cobro-1",
        medio: "debito",
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
        alExito: (datos) => {
          exitoDatos = datos;
        },
      },
      {
        cobrarCuenta: async (cuentaId, body) => {
          llamadas.push({ cuentaId, body });
          return {
            cuentaId,
            pagoId: "pago-1",
            version: body.version + 1,
            medio: body.medio,
            importe: body.importe,
            resumen: { estado: "libre", pendientes: 0, total: 0 },
          };
        },
        limpiarBorrador: (u, m) => {
          limpiados.push([u, m]);
        },
      },
    );

    expect(res).toEqual({ estado: "cobrado", mesa, medio: "debito" });
    expect(llamadas).toEqual([
      {
        cuentaId: "c-2",
        body: {
          clave: "clave-cobro-1",
          version: 3,
          medio: "debito",
          importe: 12500,
        },
      },
    ]);
    expect(limpiados).toEqual([["u-admin", "m-2"]]);
    expect(refrescos).toBe(1);
    expect(exitoDatos).toEqual({ mesa, medio: "debito" });
  });

  test("bloquea el cobro si la mesa actual cambió antes de confirmar", async () => {
    const mesa = mesaPorCobrar();
    let llamado = false;

    const res = await ejecutarCobroCuenta(
      {
        usuarioId: "u-1",
        mesaCobro: mesa,
        mesaActual: { ...mesa, version: 4, total: 15000 },
        clave: "clave-cobro-bloqueado",
        medio: "efectivo",
        refrescarSalon: () => {},
        alSalir: () => {},
      },
      {
        cobrarCuenta: async (cuentaId, body) => {
          llamado = true;
          return {
            cuentaId,
            pagoId: "pago-bloqueado",
            version: body.version + 1,
            medio: body.medio,
            importe: body.importe,
            resumen: { estado: "libre", pendientes: 0, total: 0 },
          };
        },
      },
    );

    expect(res).toEqual({ estado: "bloqueado" });
    expect(llamado).toBe(false);
  });

  test("ante error conserva el borrador y permite reintentar con la misma clave", async () => {
    const mesa = mesaPorCobrar();
    const clavesUsadas: string[] = [];
    let limpiados = 0;
    let refrescos = 0;

    const primerIntento = await ejecutarCobroCuenta(
      {
        usuarioId: "u-1",
        mesaCobro: mesa,
        mesaActual: { ...mesa },
        clave: "clave-reintento-cobro",
        medio: "transferencia",
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
      },
      {
        cobrarCuenta: async (_id, body) => {
          clavesUsadas.push(body.clave);
          throw new ErrorApi(0, "Sin conexión con el servidor", "SIN_CONEXION");
        },
        limpiarBorrador: () => {
          limpiados += 1;
        },
      },
    );

    expect(primerIntento).toEqual({
      estado: "error",
      mensaje: "Sin conexión con el servidor",
    });
    expect(limpiados).toBe(0);
    expect(refrescos).toBe(1);

    const segundoIntento = await ejecutarCobroCuenta(
      {
        usuarioId: "u-1",
        mesaCobro: mesa,
        mesaActual: { ...mesa },
        clave: "clave-reintento-cobro",
        medio: "transferencia",
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {},
      },
      {
        cobrarCuenta: async (cuentaId, body) => {
          clavesUsadas.push(body.clave);
          return {
            cuentaId,
            pagoId: "pago-reintento",
            version: body.version + 1,
            medio: body.medio,
            importe: body.importe,
            resumen: { estado: "libre", pendientes: 0, total: 0 },
          };
        },
        limpiarBorrador: () => {
          limpiados += 1;
        },
      },
    );

    expect(segundoIntento.estado).toBe("cobrado");
    expect(clavesUsadas).toEqual([
      "clave-reintento-cobro",
      "clave-reintento-cobro",
    ]);
    expect(limpiados).toBe(1);
    expect(refrescos).toBe(2);
  });

  test("ante 401 cierra sesión sin limpiar borrador ni refrescar salón", async () => {
    const mesa = mesaPorCobrar();
    let salidas = 0;
    let limpiados = 0;
    let refrescos = 0;

    const res = await ejecutarCobroCuenta(
      {
        usuarioId: "u-1",
        mesaCobro: mesa,
        mesaActual: { ...mesa },
        clave: "clave-401",
        medio: "efectivo",
        refrescarSalon: () => {
          refrescos += 1;
        },
        alSalir: () => {
          salidas += 1;
        },
      },
      {
        cobrarCuenta: async () => {
          throw new ErrorApi(401, "No autorizado");
        },
        limpiarBorrador: () => {
          limpiados += 1;
        },
      },
    );

    expect(res).toEqual({ estado: "no_autorizado" });
    expect(salidas).toBe(1);
    expect(limpiados).toBe(0);
    expect(refrescos).toBe(0);
  });
});
