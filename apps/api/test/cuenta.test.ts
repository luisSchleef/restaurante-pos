import { describe, expect, test } from "bun:test";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import { ErrorApi, type EstadoErrorHttp } from "../src/compartido/errores";
import {
  aplicar,
  CODIGOS_ERROR_CUENTA,
  ErrorCuenta,
  resumen,
  type Accion,
  type Actor,
  type CodigoErrorCuenta,
  type Cuenta,
} from "../src/modulos/salon/cuenta";
import { mapearErrorCuenta } from "../src/modulos/salon/idempotencia";

const ana: Actor = { id: "ana", rol: "mesero" };
const admin: Actor = { id: "admin", rol: "administrador" };
const inicial: Cuenta = { id: "visita-1", mesa: 4, version: 0, pedidos: [] };
const catalogo = new Map([
  ["plato", { nombre: "Pollo con papas", precio: 6000 }],
  ["bebida", { nombre: "Bebida 350 ml", precio: 1500 }],
]);
const fecha = "2026-12-22T18:00:00Z";
const ejecutar = (c: Cuenta, a: Accion, actor = ana) =>
  aplicar(c, c.version, a, actor, fecha, catalogo);
const bebida: Accion = {
  tipo: "enviar",
  pedidoId: "b",
  lineas: [{ productoId: "bebida", cantidad: 1 }],
};
const entregar: Accion = { tipo: "entregar", pedidoId: "a" };
const anular: Accion = { tipo: "anular", pedidoId: "a" };
const pago: Accion = { tipo: "cobrar", medio: "debito", importe: 15000 };
const primera = ejecutar(inicial, {
  tipo: "enviar",
  pedidoId: "a",
  lineas: [
    { productoId: "plato", cantidad: 2, nota: "Uno sin cebolla" },
    { productoId: "bebida", cantidad: 2 },
  ],
});
const lista = ejecutar(primera, entregar, admin);

describe("Mesa 04", () => {
  for (const actor of [ana, admin]) {
    test(
      actor.rol +
        " puede agregar otra ronda y cobrar el total después de entregar",
      () => {
        const segunda = ejecutar(lista, bebida, actor);
        expect(resumen(segunda)).toEqual({
          total: 16500,
          pendientes: 1,
          estado: "por_entregar",
        });
        const completa = ejecutar(segunda, { tipo: "entregar", pedidoId: "b" });
        expect(resumen(completa).estado).toBe("por_cobrar");
        const cerrada = ejecutar(completa, { ...pago, importe: 16500 }, actor);
        expect(cerrada.pago).toEqual({
          autor: actor.id,
          fecha,
          medio: "debito",
          importe: 16500,
        });
        expect(cerrada.pedidos[0]?.enviado.autor).toBe("ana");
        expect(cerrada.pedidos[0]?.resolucion?.autor).toBe("admin");
        expect(resumen(cerrada).estado).toBe("libre");
        expect(() => ejecutar(cerrada, pago)).toThrow("cerrada");
        expect(() => ejecutar(cerrada, bebida)).toThrow("cerrada");
      },
    );
  }
  test("impide cobrar antes de entregar, parcialmente o sin consumo", () => {
    for (const cuenta of [inicial, primera])
      expect(() => ejecutar(cuenta, pago)).toThrow("Cobro");
    expect(() => ejecutar(lista, { ...pago, importe: 5000 })).toThrow("Cobro");
  });
  test("solo el mesero anula una ronda pendiente", () => {
    expect(() => ejecutar(primera, anular, admin)).toThrow("Sin permiso");
    expect(() => ejecutar(lista, anular)).toThrow("no pendiente");
    const sinConsumo = ejecutar(primera, anular);
    expect(resumen(sinConsumo)).toEqual({
      total: 0,
      pendientes: 0,
      estado: "libre",
    });
    expect(sinConsumo.pago).toBeUndefined();
    expect(() => ejecutar(sinConsumo, bebida)).toThrow("cerrada");
  });
  test("un cambio de precio no altera la primera ronda", () => {
    const nuevo = new Map(catalogo).set("bebida", {
      nombre: "Bebida",
      precio: 1700,
    });
    const segunda = aplicar(lista, lista.version, bebida, ana, fecha, nuevo);
    expect(resumen(segunda).total).toBe(16700);
    expect(
      resumen(ejecutar(segunda, { tipo: "anular", pedidoId: "b" })).total,
    ).toBe(15000);
  });
  test("una cuenta desactualizada exige revisar incluso si vuelve al mismo importe", () => {
    const otra = ejecutar(ejecutar(lista, bebida), {
      tipo: "anular",
      pedidoId: "b",
    });
    expect(() =>
      aplicar(otra, lista.version, pago, admin, fecha, catalogo),
    ).toThrow("actualizada");
  });
  test("rechaza pedidos repetidos y cantidades inválidas", () => {
    expect(() => ejecutar(ejecutar(lista, bebida), bebida)).toThrow(
      "Pedido inválido",
    );
    for (const cantidad of [0, -1, 0.5, Number.MAX_SAFE_INTEGER]) {
      expect(() =>
        ejecutar(inicial, {
          ...bebida,
          lineas: [{ productoId: "bebida", cantidad }],
        }),
      ).toThrow();
    }
  });
  test("anulación parcial descuenta unidades, elimina líneas en cero y pasa a anulado al vaciar el pedido", () => {
    const conLineas: Cuenta = {
      ...primera,
      pedidos: primera.pedidos.map((p) => ({
        ...p,
        lineas: p.lineas.map((l, idx) => ({ ...l, lineaId: `l-${idx + 1}` })),
      })),
    };

    const parcial1 = ejecutar(conLineas, {
      tipo: "anular",
      pedidoId: "a",
      lineas: [{ lineaId: "l-1", cantidad: 1 }],
    });
    expect(parcial1.pedidos[0]?.resolucion).toBeUndefined();
    expect(parcial1.pedidos[0]?.lineas).toHaveLength(2);
    expect(parcial1.pedidos[0]?.lineas[0]?.cantidad).toBe(1);
    expect(resumen(parcial1)).toEqual({
      total: 9000,
      pendientes: 1,
      estado: "por_entregar",
    });

    const parcial2 = ejecutar(parcial1, {
      tipo: "anular",
      pedidoId: "a",
      lineas: [{ lineaId: "l-2", cantidad: 2 }],
    });
    expect(parcial2.pedidos[0]?.resolucion).toBeUndefined();
    expect(parcial2.pedidos[0]?.lineas).toHaveLength(1);
    expect(parcial2.pedidos[0]?.lineas[0]?.lineaId).toBe("l-1");
    expect(resumen(parcial2).total).toBe(6000);

    const vacioTotal = ejecutar(parcial2, {
      tipo: "anular",
      pedidoId: "a",
      lineas: [{ lineaId: "l-1", cantidad: 1 }],
    });
    expect(vacioTotal.pedidos[0]?.resolucion?.tipo).toBe("anulado");
    expect(resumen(vacioTotal)).toEqual({
      total: 0,
      pendientes: 0,
      estado: "libre",
    });
  });
  test("anulación parcial rechaza selecciones vacías, duplicadas, fuera de rango, ajenas o de administrador", () => {
    const conLineas: Cuenta = {
      ...primera,
      pedidos: primera.pedidos.map((p) => ({
        ...p,
        lineas: p.lineas.map((l, idx) => ({ ...l, lineaId: `l-${idx + 1}` })),
      })),
    };

    expect(() =>
      ejecutar(
        conLineas,
        {
          tipo: "anular",
          pedidoId: "a",
          lineas: [{ lineaId: "l-1", cantidad: 1 }],
        },
        admin,
      ),
    ).toThrow("Sin permiso");

    for (const lineas of [
      [],
      [
        { lineaId: "l-1", cantidad: 1 },
        { lineaId: "l-1", cantidad: 1 },
      ],
    ]) {
      expect(() =>
        ejecutar(conLineas, { tipo: "anular", pedidoId: "a", lineas }),
      ).toThrow("Selección vacía o repetida");
    }

    for (const cantidad of [0, -1, 0.5, 3]) {
      expect(() =>
        ejecutar(conLineas, {
          tipo: "anular",
          pedidoId: "a",
          lineas: [{ lineaId: "l-1", cantidad }],
        }),
      ).toThrow("Cantidad a anular inválida");
    }

    expect(() =>
      ejecutar(conLineas, {
        tipo: "anular",
        pedidoId: "a",
        lineas: [{ lineaId: "l-ajena", cantidad: 1 }],
      }),
    ).toThrow("no pertenece");
  });
});

describe("Errores de dominio tipados y mapeo HTTP exhaustivo", () => {
  function capturarErrorCuenta(fn: () => unknown): ErrorCuenta {
    try {
      fn();
    } catch (err) {
      expect(err).toBeInstanceOf(ErrorCuenta);
      return err as ErrorCuenta;
    }
    throw new Error("Se esperaba un ErrorCuenta");
  }

  test("cuenta.ts emite ErrorCuenta con código tipado para cada regla de dominio", () => {
    const conLineas: Cuenta = {
      ...primera,
      pedidos: primera.pedidos.map((p) => ({
        ...p,
        lineas: p.lineas.map((l, idx) => ({ ...l, lineaId: `l-${idx + 1}` })),
      })),
    };
    const cerrada = ejecutar(lista, pago);

    expect(
      capturarErrorCuenta(() =>
        aplicar(lista, lista.version - 1, pago, admin, fecha, catalogo),
      ).codigo,
    ).toBe("VERSION_DESACTUALIZADA");
    expect(capturarErrorCuenta(() => ejecutar(cerrada, bebida)).codigo).toBe(
      "CUENTA_CERRADA",
    );
    expect(capturarErrorCuenta(() => ejecutar(primera, pago)).codigo).toBe(
      "COBRO_NO_PERMITIDO",
    );
    expect(
      capturarErrorCuenta(() =>
        ejecutar(lista, {
          tipo: "cobrar",
          medio: "cheque" as never,
          importe: 15000,
        }),
      ).codigo,
    ).toBe("MEDIO_INVALIDO");
    expect(
      capturarErrorCuenta(() =>
        ejecutar(inicial, { tipo: "enviar", pedidoId: "", lineas: [] }),
      ).codigo,
    ).toBe("PEDIDO_INVALIDO");
    expect(
      capturarErrorCuenta(() =>
        ejecutar(inicial, {
          tipo: "enviar",
          pedidoId: "x",
          lineas: [{ productoId: "inexistente", cantidad: 1 }],
        }),
      ).codigo,
    ).toBe("LINEA_INVALIDA");
    const catalogoCaro = new Map([
      ["caro", { nombre: "Banquete", precio: LIMITES_CONTRATO.precioMax }],
    ]);
    expect(
      capturarErrorCuenta(() =>
        aplicar(
          inicial,
          inicial.version,
          {
            tipo: "enviar",
            pedidoId: "overflow",
            lineas: [{ productoId: "caro", cantidad: 21 }],
          },
          ana,
          fecha,
          catalogoCaro,
        ),
      ).codigo,
    ).toBe("IMPORTE_FUERA_DE_RANGO");

    // Frontera exacta de importeMax (2_000_000_000) permitida; +1 rechazada en resumen y entre rondas.
    const catalogoFrontera = new Map([
      ["alto", { nombre: "Banquete", precio: 50_000_000 }],
      ["uno", { nombre: "Adicional", precio: 1 }],
    ]);
    const rondaFrontera = aplicar(
      inicial,
      inicial.version,
      {
        tipo: "enviar",
        pedidoId: "frontera-1",
        lineas: [{ productoId: "alto", cantidad: 40 }],
      },
      ana,
      fecha,
      catalogoFrontera,
    );
    expect(resumen(rondaFrontera).total).toBe(LIMITES_CONTRATO.importeMax);
    expect(
      capturarErrorCuenta(() =>
        aplicar(
          rondaFrontera,
          rondaFrontera.version,
          {
            tipo: "enviar",
            pedidoId: "frontera-2",
            lineas: [{ productoId: "uno", cantidad: 1 }],
          },
          ana,
          fecha,
          catalogoFrontera,
        ),
      ).codigo,
    ).toBe("IMPORTE_FUERA_DE_RANGO");

    // Frontera exacta de cantidadMax y notaMax permitida.
    const conTopesValidos = ejecutar(inicial, {
      tipo: "enviar",
      pedidoId: "topes-ok",
      lineas: [
        {
          productoId: "bebida",
          cantidad: LIMITES_CONTRATO.cantidadMax,
          nota: "n".repeat(LIMITES_CONTRATO.notaMax),
        },
      ],
    });
    expect(resumen(conTopesValidos).total).toBe(
      LIMITES_CONTRATO.cantidadMax * 1500,
    );
    expect(
      capturarErrorCuenta(() =>
        ejecutar(inicial, {
          tipo: "enviar",
          pedidoId: "cant-max",
          lineas: [
            { productoId: "plato", cantidad: LIMITES_CONTRATO.cantidadMax + 1 },
          ],
        }),
      ).codigo,
    ).toBe("LINEA_INVALIDA");
    expect(
      capturarErrorCuenta(() =>
        ejecutar(inicial, {
          tipo: "enviar",
          pedidoId: "nota-max",
          lineas: [
            {
              productoId: "plato",
              cantidad: 1,
              nota: "x".repeat(LIMITES_CONTRATO.notaMax + 1),
            },
          ],
        }),
      ).codigo,
    ).toBe("LINEA_INVALIDA");
    expect(
      capturarErrorCuenta(() => ejecutar(primera, anular, admin)).codigo,
    ).toBe("SIN_PERMISO_ANULAR");
    expect(capturarErrorCuenta(() => ejecutar(lista, anular)).codigo).toBe(
      "PEDIDO_NO_PENDIENTE",
    );
    expect(
      capturarErrorCuenta(() =>
        ejecutar(conLineas, { tipo: "anular", pedidoId: "a", lineas: [] }),
      ).codigo,
    ).toBe("SELECCION_ANULACION_INVALIDA");
    expect(
      capturarErrorCuenta(() =>
        ejecutar(conLineas, {
          tipo: "anular",
          pedidoId: "a",
          lineas: [{ lineaId: "l-1", cantidad: 99 }],
        }),
      ).codigo,
    ).toBe("CANTIDAD_ANULAR_INVALIDA");
    expect(
      capturarErrorCuenta(() =>
        ejecutar(conLineas, {
          tipo: "anular",
          pedidoId: "a",
          lineas: [{ lineaId: "l-ajena", cantidad: 1 }],
        }),
      ).codigo,
    ).toBe("LINEA_NO_PERTENECE_PEDIDO");
  });

  test("mapearErrorCuenta mapea exhaustivamente por código sin depender del texto del mensaje", () => {
    const esperado: Record<
      CodigoErrorCuenta,
      { estadoHttp: EstadoErrorHttp; codigo: string }
    > = {
      SIN_PERMISO_ANULAR: { estadoHttp: 403, codigo: "SIN_PERMISO" },
      VERSION_DESACTUALIZADA: { estadoHttp: 409, codigo: "CONFLICTO_ESTADO" },
      CUENTA_CERRADA: { estadoHttp: 409, codigo: "CONFLICTO_ESTADO" },
      COBRO_NO_PERMITIDO: { estadoHttp: 409, codigo: "CONFLICTO_ESTADO" },
      PEDIDO_NO_PENDIENTE: { estadoHttp: 409, codigo: "CONFLICTO_ESTADO" },
      IMPORTE_FUERA_DE_RANGO: { estadoHttp: 400, codigo: "DATOS_INVALIDOS" },
      MEDIO_INVALIDO: { estadoHttp: 400, codigo: "DATOS_INVALIDOS" },
      PEDIDO_INVALIDO: { estadoHttp: 400, codigo: "DATOS_INVALIDOS" },
      LINEA_INVALIDA: { estadoHttp: 400, codigo: "DATOS_INVALIDOS" },
      SELECCION_ANULACION_INVALIDA: {
        estadoHttp: 400,
        codigo: "DATOS_INVALIDOS",
      },
      CANTIDAD_ANULAR_INVALIDA: { estadoHttp: 400, codigo: "DATOS_INVALIDOS" },
      LINEA_NO_PERTENECE_PEDIDO: { estadoHttp: 400, codigo: "DATOS_INVALIDOS" },
    };

    for (const codigo of CODIGOS_ERROR_CUENTA) {
      const errorDominio = new ErrorCuenta(
        codigo,
        "texto neutro sin palabras clave",
      );
      expect(() => mapearErrorCuenta(errorDominio)).toThrow(ErrorApi);
      try {
        mapearErrorCuenta(errorDominio);
      } catch (err) {
        expect(err).toBeInstanceOf(ErrorApi);
        const apiErr = err as ErrorApi;
        expect(apiErr.estadoHttp).toBe(esperado[codigo].estadoHttp);
        expect(apiErr.codigo).toBe(esperado[codigo].codigo);
        expect(apiErr.message).toBe("texto neutro sin palabras clave");
      }
    }

    const yaApi = new ErrorApi(409, "Conflicto previo", "CLAVE_CONFLICTO");
    expect(() => mapearErrorCuenta(yaApi)).toThrow(yaApi);

    const inesperado = new TypeError("fallo inesperado");
    expect(() => mapearErrorCuenta(inesperado)).toThrow(inesperado);
  });
});
