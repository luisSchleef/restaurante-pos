export function generarClave(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") {
    return c.randomUUID();
  }
  if (c && typeof c.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
      "",
    );
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export type LineaBorrador = {
  productoId: string;
  cantidad: number;
  nota: string;
  nombre?: string;
  precio?: number;
};

export type BorradorMesa = {
  clave: string;
  cuentaId: string | null;
  lineas: Record<string, LineaBorrador>;
};

const PREFIJO_BORRADOR = "mesa-pos:borrador:";

function storageKey(usuarioId: string, mesaId: string): string {
  return `${PREFIJO_BORRADOR}${usuarioId}:${mesaId}`;
}

function leerClave(clave: string): string | null {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}

function escribirClave(clave: string, valor: string): void {
  try {
    localStorage.setItem(clave, valor);
  } catch {
    // Ignorar si el almacenamiento está lleno o restringido.
  }
}

function removerClave(clave: string): void {
  try {
    localStorage.removeItem(clave);
  } catch {
    // Ignorar si el almacenamiento está restringido.
  }
}

function parsearBorrador(raw: string): BorradorMesa | null {
  try {
    const parsed = JSON.parse(raw) as Partial<BorradorMesa> | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    if (parsed.cuentaId !== null && typeof parsed.cuentaId !== "string") {
      return null;
    }
    const lineas =
      parsed.lineas &&
      typeof parsed.lineas === "object" &&
      !Array.isArray(parsed.lineas)
        ? parsed.lineas
        : {};
    return {
      clave:
        typeof parsed.clave === "string" && parsed.clave
          ? parsed.clave
          : generarClave(),
      cuentaId: parsed.cuentaId,
      lineas,
    };
  } catch {
    return null;
  }
}

function coincideVisita(
  borrador: BorradorMesa,
  cuentaIdActual: string | null,
): boolean {
  // Si la mesa cambió de visita (se cerró y se abrió otra), descartar el borrador anterior.
  return borrador.cuentaId === cuentaIdActual || borrador.cuentaId === null;
}

export function cargarBorrador(
  usuarioId: string,
  mesaId: string,
  cuentaIdActual: string | null,
): BorradorMesa {
  const raw = leerClave(storageKey(usuarioId, mesaId));
  if (raw !== null) {
    const parsed = parsearBorrador(raw);
    if (parsed && coincideVisita(parsed, cuentaIdActual)) {
      return parsed;
    }
  }
  return { clave: generarClave(), cuentaId: cuentaIdActual, lineas: {} };
}

export function guardarBorrador(
  usuarioId: string,
  mesaId: string,
  borrador: BorradorMesa,
): void {
  const tieneLineas = Object.keys(borrador.lineas).length > 0;
  if (!tieneLineas) {
    limpiarBorrador(usuarioId, mesaId);
    return;
  }
  escribirClave(storageKey(usuarioId, mesaId), JSON.stringify(borrador));
}

export function limpiarBorrador(usuarioId: string, mesaId: string): void {
  removerClave(storageKey(usuarioId, mesaId));
}

export function cantidadEnBorrador(borrador: BorradorMesa): number {
  return Object.values(borrador.lineas).reduce((s, l) => s + l.cantidad, 0);
}
