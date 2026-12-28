import type { EstadoComanda, MedioPago } from "@mesa-pos/contracts";

export type { EstadoComanda, MedioPago };

export const MEDIOS_PAGO: readonly { valor: MedioPago; etiqueta: string }[] = [
  { valor: "efectivo", etiqueta: "Efectivo" },
  { valor: "debito", etiqueta: "Débito" },
  { valor: "transferencia", etiqueta: "Transferencia" },
];

export function etiquetaMedio(medio: MedioPago): string {
  return MEDIOS_PAGO.find((m) => m.valor === medio)?.etiqueta ?? medio;
}

export function pesos(n: number): string {
  return `$${n.toLocaleString("es-CL")}`;
}

export function numMesa(n: number): string {
  return String(n).padStart(2, "0");
}

export function etiquetaMesa(numero: number, nombre?: string | null): string {
  return nombre?.trim() ? nombre.trim() : `Mesa ${numMesa(numero)}`;
}

export function etiquetaMesaCompleta(
  numero: number,
  nombre?: string | null,
): string {
  const base = `Mesa ${numMesa(numero)}`;
  return nombre?.trim() ? `${base}, ${nombre.trim()}` : base;
}

export function horaLocal(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function minutosDesde(iso: string | null, ahoraMs: number): number {
  if (!iso) return 0;
  return Math.max(0, Math.floor((ahoraMs - Date.parse(iso)) / 60_000));
}

export function textoEspera(iso: string | null, ahoraMs: number): string {
  const min = minutosDesde(iso, ahoraMs);
  return min > 0 ? `${min} min` : "Ahora";
}

export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function hoyLocal(
  zonaHoraria?: string,
  ahora: Date = new Date(),
): string {
  try {
    return new Intl.DateTimeFormat(
      "en-CA",
      zonaHoraria ? { timeZone: zonaHoraria } : undefined,
    ).format(ahora);
  } catch {
    return new Intl.DateTimeFormat("en-CA").format(ahora);
  }
}

export function msHastaProximoChequeoDia(
  zonaHoraria?: string,
  ahora: Date = new Date(),
): number {
  try {
    const partes = new Intl.DateTimeFormat("en-GB", {
      ...(zonaHoraria ? { timeZone: zonaHoraria } : {}),
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(ahora);
    const hora = Number(partes.find((p) => p.type === "hour")?.value ?? 0);
    const minuto = Number(partes.find((p) => p.type === "minute")?.value ?? 0);
    const segundo = Number(partes.find((p) => p.type === "second")?.value ?? 0);
    const segundosRestantes = 86_400 - (hora * 3600 + minuto * 60 + segundo);
    const msRestantes = segundosRestantes * 1000 - ahora.getMilliseconds() + 50;
    return Math.min(Math.max(msRestantes, 250), 60_000);
  } catch {
    return 60_000;
  }
}

export function etiquetaComanda(estado: EstadoComanda): string | null {
  switch (estado) {
    case "pendiente":
    case "reservada":
      return "Impresión pendiente";
    case "incierta":
      return "Verificar con cocina";
    default:
      return null;
  }
}
