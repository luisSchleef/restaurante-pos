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

function formatTicketDate(iso: string, zonaHoraria: string): string {
  return new Date(iso).toLocaleString("es-CL", {
    timeZone: zonaHoraria,
    dateStyle: "short",
    timeStyle: "short",
    hour12: false,
  });
}

function createEscPosWriter(papel: 58 | 80) {
  const columnas = papel === 80 ? 48 : 32;
  const partes: Buffer[] = [];

  const cmd = (...bytes: number[]) => {
    partes.push(Buffer.from(bytes));
  };

  const linea = (texto: string, grande = false) => {
    if (grande) cmd(29, 33, 17);
    const ancho = grande ? Math.floor(columnas / 2) : columnas;
    for (const fila of ajustarAncho(limpiar(texto), ancho)) {
      partes.push(Buffer.from(`${fila}\n`, "latin1"));
    }
    if (grande) cmd(29, 33, 0);
  };

  return {
    cmd,
    linea,
    separador: () => linea("-".repeat(columnas)),
    // Inicializar, código de página Windows-1252, centrar.
    iniciarCentrado: () => cmd(27, 64, 27, 116, 16, 27, 97, 1),
    alinearIzquierda: () => cmd(27, 97, 0),
    // Avanzar 4 líneas y corte completo.
    finalizarCorte: () => {
      cmd(27, 100, 4, 29, 86, 0);
      return Buffer.concat(partes);
    },
  };
}

export function formatearComanda(
  comanda: ComandaTicket,
  opciones: { papel?: 58 | 80; zonaHoraria?: string } = {},
): Buffer {
  const papel = opciones.papel ?? 80;
  const zonaHoraria = opciones.zonaHoraria ?? "America/Santiago";
  const writer = createEscPosWriter(papel);

  const mesaTexto = `MESA ${String(comanda.mesaNumero).padStart(2, "0")}`;
  const fechaTexto = formatTicketDate(comanda.enviadoEn, zonaHoraria);

  writer.iniciarCentrado();
  writer.linea(
    (comanda.nombreRestaurante?.trim() || "Restaurante").toUpperCase(),
  );
  if (comanda.esCopia) writer.linea("*** COPIA ***", true);
  if (comanda.anulacion) {
    writer.linea("ANULACIÓN", true);
    writer.linea(
      comanda.anulacion === "total" ? "PEDIDO COMPLETO" : "PARCIAL",
      true,
    );
    writer.linea("NO PREPARAR ESTAS UNIDADES");
  } else {
    writer.linea("COCINA", true);
  }
  writer.linea(mesaTexto, true);
  if (comanda.mesaNombre?.trim()) {
    writer.linea(comanda.mesaNombre, true);
  }
  writer.linea(`Pedido #${comanda.numeroPedido}`);

  writer.alinearIzquierda();
  writer.linea(fechaTexto);
  writer.linea(`Mesero: ${comanda.mesero}`);
  writer.separador();

  let totalUnidades = 0;
  for (const item of comanda.lineas) {
    totalUnidades += item.cantidad;
    writer.cmd(27, 69, 1);
    writer.linea(`${item.cantidad} x ${item.nombre}`, true);
    writer.cmd(27, 69, 0);
    if (item.nota?.trim()) {
      writer.linea(`* ${item.nota}`);
    }
  }

  writer.separador();
  writer.linea(`Total unidades: ${totalUnidades}`);
  if (comanda.esCopia) writer.linea("*** COPIA ***");

  return writer.finalizarCorte();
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
  const writer = createEscPosWriter(papel);
  const fechaTexto = formatTicketDate(datos.fechaIso, zonaHoraria);

  writer.iniciarCentrado();
  writer.linea(
    (datos.nombreRestaurante?.trim() || "Restaurante").toUpperCase(),
  );
  writer.linea("TICKET DE PRUEBA", true);
  writer.linea(datos.nombreImpresora?.trim() || "Cocina");

  writer.alinearIzquierda();
  writer.separador();
  writer.linea(`Fecha: ${fechaTexto}`);
  writer.linea(`Destino: ${datos.host}:${datos.puerto}`);
  writer.linea(`Papel: ${papel} mm`);
  writer.separador();
  writer.linea("Mesa POS · Impresora operativa");

  return writer.finalizarCorte();
}
