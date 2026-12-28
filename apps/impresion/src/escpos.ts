import type { LineaComanda, TrabajoComanda } from "@mesa-pos/contracts";

export type ComandaTicket = Omit<
  TrabajoComanda,
  "mesaNombre" | "nombreRestaurante" | "intentos" | "lineas"
> & {
  mesaNombre?: string | null;
  nombreRestaurante?: string;
  intentos?: number;
  lineas: readonly LineaComanda[];
};

// ESC t 16 selecciona Windows-1252. Solo emitimos texto imprimible;
// cualquier secuencia ESC/POS inyectada en notas o nombres se elimina.
function limpiar(texto: string): string {
  return (
    texto
      .normalize("NFC")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: ESC/POS elimina caracteres de control ASCII antes de imprimir
      .replace(/[\s\x00-\x1f\x7f-\x9f]+/gu, " ")
      .trim()
      .replace(/[‘’]/gu, "'")
      .replace(/[“”]/gu, '"')
      .replace(/[–—]/gu, "-")
      .replace(/[^ -~\xa0-\xff]/gu, "?")
  );
}

function ajustarAncho(texto: string, ancho: number): string[] {
  if (!texto) return [""];
  const filas: string[] = [];
  let resto = texto;
  while (resto.length > ancho) {
    const corte = resto.lastIndexOf(" ", ancho);
    const idx = corte > 0 ? corte : ancho;
    filas.push(resto.slice(0, idx));
    resto = resto.slice(idx).trimStart();
  }
  filas.push(resto);
  return filas;
}

export function formatearComanda(
  comanda: ComandaTicket,
  opciones: { papel?: 58 | 80; zonaHoraria?: string } = {},
): Buffer {
  const papel = opciones.papel ?? 80;
  const zonaHoraria = opciones.zonaHoraria ?? "America/Santiago";
  const columnas = papel === 80 ? 48 : 32;
  const partes: Buffer[] = [];

  const cmd = (...bytes: number[]) => partes.push(Buffer.from(bytes));
  const linea = (texto: string, grande = false) => {
    if (grande) cmd(29, 33, 17);
    const ancho = grande ? Math.floor(columnas / 2) : columnas;
    for (const fila of ajustarAncho(limpiar(texto), ancho)) {
      partes.push(Buffer.from(`${fila}\n`, "latin1"));
    }
    if (grande) cmd(29, 33, 0);
  };
  const separador = () => linea("-".repeat(columnas));

  const mesaTexto = `MESA ${String(comanda.mesaNumero).padStart(2, "0")}`;
  const fechaTexto = new Date(comanda.enviadoEn).toLocaleString("es-CL", {
    timeZone: zonaHoraria,
    dateStyle: "short",
    timeStyle: "short",
    hour12: false,
  });

  // Inicializar, código de página Windows-1252, centrar.
  cmd(27, 64, 27, 116, 16, 27, 97, 1);
  linea((comanda.nombreRestaurante?.trim() || "Restaurante").toUpperCase());
  if (comanda.esCopia) linea("*** COPIA ***", true);
  if (comanda.anulacion) {
    linea("ANULACIÓN", true);
    linea(comanda.anulacion === "total" ? "PEDIDO COMPLETO" : "PARCIAL", true);
    linea("NO PREPARAR ESTAS UNIDADES");
  } else linea("COCINA", true);
  linea(mesaTexto, true);
  if (comanda.mesaNombre?.trim()) {
    linea(comanda.mesaNombre, true);
  }
  linea(`Pedido #${comanda.numeroPedido}`);

  // Alinear a la izquierda para metadatos y productos.
  cmd(27, 97, 0);
  linea(fechaTexto);
  linea(`Mesero: ${comanda.mesero}`);
  separador();

  let totalUnidades = 0;
  for (const item of comanda.lineas) {
    totalUnidades += item.cantidad;
    cmd(27, 69, 1);
    linea(`${item.cantidad} x ${item.nombre}`, true);
    cmd(27, 69, 0);
    if (item.nota?.trim()) {
      linea(`* ${item.nota}`);
    }
  }

  separador();
  linea(`Total unidades: ${totalUnidades}`);
  if (comanda.esCopia) linea("*** COPIA ***");

  // Avanzar 4 líneas y corte completo.
  cmd(27, 100, 4, 29, 86, 0);
  return Buffer.concat(partes);
}

export function formatearTicketPrueba(datos: {
  nombreRestaurante?: string;
  nombreImpresora?: string;
  host: string;
  puerto: number;
  papel?: 58 | 80;
  fechaIso: string;
  zonaHoraria?: string;
}): Buffer {
  const papel = datos.papel ?? 80;
  const zonaHoraria = datos.zonaHoraria ?? "America/Santiago";
  const columnas = papel === 80 ? 48 : 32;
  const partes: Buffer[] = [];

  const cmd = (...bytes: number[]) => partes.push(Buffer.from(bytes));
  const linea = (texto: string, grande = false) => {
    if (grande) cmd(29, 33, 17);
    const ancho = grande ? Math.floor(columnas / 2) : columnas;
    for (const fila of ajustarAncho(limpiar(texto), ancho)) {
      partes.push(Buffer.from(`${fila}\n`, "latin1"));
    }
    if (grande) cmd(29, 33, 0);
  };
  const separador = () => linea("-".repeat(columnas));

  const fechaTexto = new Date(datos.fechaIso).toLocaleString("es-CL", {
    timeZone: zonaHoraria,
    dateStyle: "short",
    timeStyle: "short",
    hour12: false,
  });

  // Inicializar, código de página Windows-1252, centrar.
  cmd(27, 64, 27, 116, 16, 27, 97, 1);
  linea((datos.nombreRestaurante?.trim() || "Restaurante").toUpperCase());
  linea("TICKET DE PRUEBA", true);
  linea(datos.nombreImpresora?.trim() || "Cocina");

  // Alinear a la izquierda para los detalles técnicos.
  cmd(27, 97, 0);
  separador();
  linea(`Fecha: ${fechaTexto}`);
  linea(`Destino: ${datos.host}:${datos.puerto}`);
  linea(`Papel: ${papel} mm`);
  separador();
  linea("Mesa POS · Impresora operativa");

  // Avanzar 4 líneas y corte completo.
  cmd(27, 100, 4, 29, 86, 0);
  return Buffer.concat(partes);
}
