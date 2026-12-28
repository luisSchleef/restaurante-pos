import { afterEach, describe, expect, test } from "bun:test";
import {
  cantidadEnBorrador,
  cargarBorrador,
  generarClave,
  guardarBorrador,
  limpiarBorrador,
  type BorradorMesa,
} from "../src/shared/lib/borradores";

const originalLocalStorage = Object.getOwnPropertyDescriptor(
  globalThis,
  "localStorage",
);

function instalarStorageMock(opciones?: {
  inicial?: Record<string, string>;
  fallarGetItem?: boolean;
  fallarSetItem?: boolean;
  fallarRemoveItem?: boolean;
}) {
  const datos = new Map<string, string>(
    Object.entries(opciones?.inicial ?? {}),
  );
  const fallarGet = opciones?.fallarGetItem ?? false;
  let fallarSet = opciones?.fallarSetItem ?? false;
  const fallarRemove = opciones?.fallarRemoveItem ?? false;
  const storage: Storage = {
    get length() {
      return datos.size;
    },
    clear() {
      datos.clear();
    },
    getItem(key: string) {
      if (fallarGet) {
        throw new Error("SecurityError");
      }
      return datos.has(key) ? datos.get(key)! : null;
    },
    key(index: number) {
      return Array.from(datos.keys())[index] ?? null;
    },
    removeItem(key: string) {
      if (fallarRemove) {
        throw new Error("SecurityError");
      }
      datos.delete(key);
    },
    setItem(key: string, value: string) {
      if (fallarSet) {
        throw new Error("QuotaExceededError");
      }
      datos.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
  });
  return {
    datos,
    setFallarEscritura(valor: boolean) {
      fallarSet = valor;
    },
  };
}

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  } else {
    Reflect.deleteProperty(globalThis, "localStorage");
  }
});

describe("generarClave en contextos HTTP sin randomUUID", () => {
  test("genera un UUID v4 válido incluso cuando crypto.randomUUID no existe", () => {
    const original = globalThis.crypto;
    const soloGetRandomValues = {
      getRandomValues: (arr: Uint8Array) => original.getRandomValues(arr),
    };
    Object.defineProperty(globalThis, "crypto", {
      value: soloGetRandomValues,
      configurable: true,
    });
    try {
      const a = generarClave();
      const b = generarClave();
      expect(a).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(a).not.toBe(b);
    } finally {
      Object.defineProperty(globalThis, "crypto", {
        value: original,
        configurable: true,
      });
    }
  });
});

describe("borradores en localStorage con prefijo mesa-pos:borrador:", () => {
  const borradorBase: BorradorMesa = {
    clave: "idemp-visita-1",
    cuentaId: "cuenta-1",
    lineas: {
      "prod-1": {
        productoId: "prod-1",
        cantidad: 2,
        nota: "Sin sal",
        nombre: "Pollo",
        precio: 6000,
      },
    },
  };

  test("guarda y lee exclusivamente bajo mesa-pos:borrador: preservando clave idempotente y contenido", () => {
    const { datos } = instalarStorageMock();

    guardarBorrador("u1", "m4", borradorBase);

    expect(Array.from(datos.keys())).toEqual(["mesa-pos:borrador:u1:m4"]);
    expect(cargarBorrador("u1", "m4", "cuenta-1")).toEqual(borradorBase);
    expect(cargarBorrador("u1", "m4", "cuenta-1")).toEqual(borradorBase);
    expect(cantidadEnBorrador(borradorBase)).toBe(2);
  });

  test("aísla borradores por usuario y mesa sin tocar claves ajenas", () => {
    const borradorOtroUsuario: BorradorMesa = {
      clave: "idemp-u2",
      cuentaId: "cuenta-1",
      lineas: {
        "prod-2": { productoId: "prod-2", cantidad: 1, nota: "" },
      },
    };
    const borradorOtraMesa: BorradorMesa = {
      clave: "idemp-m5",
      cuentaId: "cuenta-5",
      lineas: {
        "prod-3": { productoId: "prod-3", cantidad: 3, nota: "Frio" },
      },
    };

    const { datos } = instalarStorageMock({
      inicial: {
        "mesa-pos:borrador:u1:m4": JSON.stringify(borradorBase),
        "mesa-pos:borrador:u2:m4": JSON.stringify(borradorOtroUsuario),
        "mesa-pos:borrador:u1:m5": JSON.stringify(borradorOtraMesa),
        "preferencias:tema": "oscuro",
      },
    });

    expect(cargarBorrador("u1", "m4", "cuenta-1")).toEqual(borradorBase);
    expect(cargarBorrador("u2", "m4", "cuenta-1")).toEqual(borradorOtroUsuario);
    expect(cargarBorrador("u1", "m5", "cuenta-5")).toEqual(borradorOtraMesa);

    limpiarBorrador("u1", "m4");

    expect(datos.has("mesa-pos:borrador:u1:m4")).toBe(false);
    expect(datos.get("mesa-pos:borrador:u2:m4")).toBe(
      JSON.stringify(borradorOtroUsuario),
    );
    expect(datos.get("mesa-pos:borrador:u1:m5")).toBe(
      JSON.stringify(borradorOtraMesa),
    );
    expect(datos.get("preferencias:tema")).toBe("oscuro");
  });

  test("aísla por visita y conserva borradores creados con mesa libre (cuentaId null)", () => {
    const borradorLibre: BorradorMesa = {
      clave: "idemp-libre",
      cuentaId: null,
      lineas: {
        "prod-1": { productoId: "prod-1", cantidad: 1, nota: "" },
      },
    };

    const { datos } = instalarStorageMock({
      inicial: {
        "mesa-pos:borrador:u1:m4": JSON.stringify(borradorBase),
      },
    });

    const otraVisita = cargarBorrador("u1", "m4", "cuenta-2");
    expect(otraVisita.cuentaId).toBe("cuenta-2");
    expect(otraVisita.lineas).toEqual({});
    expect(otraVisita.clave).not.toBe(borradorBase.clave);

    const mesaCerrada = cargarBorrador("u1", "m4", null);
    expect(mesaCerrada.cuentaId).toBeNull();
    expect(mesaCerrada.lineas).toEqual({});
    expect(mesaCerrada.clave).not.toBe(borradorBase.clave);

    datos.set("mesa-pos:borrador:u1:m4", JSON.stringify(borradorLibre));
    expect(cargarBorrador("u1", "m4", null)).toEqual(borradorLibre);
    expect(cargarBorrador("u1", "m4", "cuenta-reciente")).toEqual(
      borradorLibre,
    );
  });

  test("limpiarBorrador y guardarBorrador vacío eliminan solo el borrador actual", () => {
    const { datos } = instalarStorageMock({
      inicial: {
        "mesa-pos:borrador:u1:m4": JSON.stringify(borradorBase),
        "preferencias:idioma": "es",
      },
    });

    limpiarBorrador("u1", "m4");
    expect(datos.has("mesa-pos:borrador:u1:m4")).toBe(false);
    expect(datos.get("preferencias:idioma")).toBe("es");

    const trasLimpiar = cargarBorrador("u1", "m4", "cuenta-1");
    expect(trasLimpiar.lineas).toEqual({});
    expect(trasLimpiar.clave).not.toBe(borradorBase.clave);

    guardarBorrador("u1", "m4", borradorBase);
    expect(datos.has("mesa-pos:borrador:u1:m4")).toBe(true);

    guardarBorrador("u1", "m4", {
      clave: "idemp-vacio",
      cuentaId: "cuenta-1",
      lineas: {},
    });
    expect(datos.has("mesa-pos:borrador:u1:m4")).toBe(false);
    expect(datos.get("preferencias:idioma")).toBe("es");

    const trasVaciar = cargarBorrador("u1", "m4", "cuenta-1");
    expect(trasVaciar.lineas).toEqual({});
  });

  test("tolera datos corruptos o incompletos en localStorage", () => {
    const { datos } = instalarStorageMock({
      inicial: {
        "mesa-pos:borrador:u1:m4": "{json-invalido",
        "preferencias:tema": "claro",
      },
    });

    const desdeJsonInvalido = cargarBorrador("u1", "m4", "cuenta-1");
    expect(desdeJsonInvalido.cuentaId).toBe("cuenta-1");
    expect(desdeJsonInvalido.lineas).toEqual({});
    expect(desdeJsonInvalido.clave.length).toBeGreaterThan(0);

    for (const rawInvalido of [
      "null",
      "[]",
      JSON.stringify({ clave: "k1", cuentaId: 123, lineas: {} }),
    ]) {
      datos.set("mesa-pos:borrador:u1:m4", rawInvalido);
      const recuperado = cargarBorrador("u1", "m4", "cuenta-1");
      expect(recuperado.cuentaId).toBe("cuenta-1");
      expect(recuperado.lineas).toEqual({});
      expect(recuperado.clave.length).toBeGreaterThan(0);
    }

    datos.set(
      "mesa-pos:borrador:u1:m4",
      JSON.stringify({ clave: "", cuentaId: "cuenta-1", lineas: [] }),
    );
    const normalizado = cargarBorrador("u1", "m4", "cuenta-1");
    expect(normalizado.cuentaId).toBe("cuenta-1");
    expect(normalizado.lineas).toEqual({});
    expect(normalizado.clave.length).toBeGreaterThan(0);

    expect(datos.get("preferencias:tema")).toBe("claro");
  });

  test("tolera almacenamiento lleno o restringido sin lanzar excepciones", () => {
    const { datos, setFallarEscritura } = instalarStorageMock({
      inicial: {
        "preferencias:tema": "oscuro",
      },
      fallarSetItem: true,
    });

    expect(() => guardarBorrador("u1", "m4", borradorBase)).not.toThrow();
    expect(datos.has("mesa-pos:borrador:u1:m4")).toBe(false);
    expect(datos.get("preferencias:tema")).toBe("oscuro");

    setFallarEscritura(false);
    guardarBorrador("u1", "m4", borradorBase);
    expect(cargarBorrador("u1", "m4", "cuenta-1")).toEqual(borradorBase);

    instalarStorageMock({
      fallarGetItem: true,
      fallarSetItem: true,
      fallarRemoveItem: true,
    });

    const desdeRestringido = cargarBorrador("u1", "m4", "cuenta-1");
    expect(desdeRestringido.cuentaId).toBe("cuenta-1");
    expect(desdeRestringido.lineas).toEqual({});
    expect(desdeRestringido.clave.length).toBeGreaterThan(0);
    expect(() => guardarBorrador("u1", "m4", borradorBase)).not.toThrow();
    expect(() => limpiarBorrador("u1", "m4")).not.toThrow();

    Object.defineProperty(globalThis, "localStorage", {
      get() {
        throw new Error("SecurityError");
      },
      configurable: true,
    });

    const sinAcceso = cargarBorrador("u1", "m4", "cuenta-1");
    expect(sinAcceso.cuentaId).toBe("cuenta-1");
    expect(sinAcceso.lineas).toEqual({});
    expect(sinAcceso.clave.length).toBeGreaterThan(0);
    expect(() => guardarBorrador("u1", "m4", borradorBase)).not.toThrow();
    expect(() => limpiarBorrador("u1", "m4")).not.toThrow();
  });
});
