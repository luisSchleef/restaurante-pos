import {
  validarDestinoImpresion,
  type PoliticaDestinoImpresion,
  type RespuestaSincronizarConector,
  type ResultadoReporteComanda,
  type SolicitudReportarComanda,
  type SolicitudSiguienteComanda,
  type TrabajoPruebaImpresion,
} from "@mesa-pos/contracts";
import {
  reportarResultadoComandaApi,
  reportarResultadoPruebaApi,
  reservarSiguienteComandaApi,
  sincronizarConApi,
} from "./api-client";
import type { ConfigDestino } from "./config";
import { formatearComanda, formatearTicketPrueba } from "./escpos";
import { crearDestinoTcp, type DestinoImpresion } from "./transporte";

export { sincronizarConApi };

export type OpcionesWorker = {
  apiUrl: string;
  token: string;
  destino: DestinoImpresion;
  papel?: 58 | 80;
  zonaHoraria?: string;
  leaseSegundos?: number;
  fetchFn?: typeof fetch;
};

export type OpcionesServicioDinamico = {
  apiUrl: string;
  token: string;
  politicaDestino: PoliticaDestinoImpresion;
  zonaHoraria?: string;
  intervaloMs?: number;
  leaseSegundos?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  log?: (msg: string) => void;
  crearDestino?: (opciones: {
    host: string;
    port: number;
    timeoutMs?: number;
    politicaDestino: PoliticaDestinoImpresion;
  }) => DestinoImpresion;
};

export type ResultadoCiclo =
  | { procesada: false }
  | {
      procesada: true;
      comandaId: string;
      pedidoId: string;
      resultado: ResultadoReporteComanda;
      error?: string;
    };

export async function ejecutarPruebaImpresion(
  prueba: TrabajoPruebaImpresion,
  opciones: {
    apiUrl: string;
    token: string;
    politicaDestino: PoliticaDestinoImpresion;
    zonaHoraria?: string;
    fetchFn?: typeof fetch;
    crearDestino?: OpcionesServicioDinamico["crearDestino"];
  },
): Promise<{ ok: boolean; mensaje: string }> {
  const validacion = validarDestinoImpresion(
    prueba.host,
    prueba.puerto,
    opciones.politicaDestino,
  );

  let resultado: { ok: boolean; mensaje: string };

  if (!validacion.ok) {
    resultado = { ok: false, mensaje: validacion.error };
  } else {
    const fabrica = opciones.crearDestino ?? crearDestinoTcp;
    const destino = fabrica({
      host: validacion.host,
      port: validacion.puerto,
      timeoutMs: prueba.tipo === "conexion" ? 5000 : 8000,
      politicaDestino: opciones.politicaDestino,
    });

    if (prueba.tipo === "conexion") {
      if (destino.probarConexion) {
        resultado = await destino.probarConexion();
      } else {
        resultado = {
          ok: false,
          mensaje: "El transporte actual no soporta prueba de conexión",
        };
      }
    } else {
      const bytes = formatearTicketPrueba({
        nombreRestaurante: prueba.nombreRestaurante,
        nombreImpresora: prueba.nombreImpresora,
        host: validacion.host,
        puerto: validacion.puerto,
        papel: prueba.papel,
        fechaIso: prueba.creadoEn,
        zonaHoraria: opciones.zonaHoraria ?? "America/Santiago",
      });
      const envio = await destino.enviar(bytes);
      if (envio.resultado === "impresa") {
        resultado = {
          ok: true,
          mensaje: "Ticket de prueba impreso correctamente",
        };
      } else if (envio.resultado === "incierta") {
        resultado = {
          ok: false,
          mensaje:
            envio.error ||
            "Resultado incierto; verifica si salió el ticket en cocina",
        };
      } else {
        resultado = {
          ok: false,
          mensaje: envio.error || "No se pudo imprimir el ticket de prueba",
        };
      }
    }
  }

  const { prueba: confirmada } = await reportarResultadoPruebaApi(
    opciones,
    prueba.id,
    {
      ok: resultado.ok,
      mensaje: resultado.mensaje,
    },
  );
  return {
    ok: confirmada.ok,
    mensaje: confirmada.mensaje ?? resultado.mensaje,
  };
}

export async function procesarSiguiente(
  opciones: OpcionesWorker,
): Promise<ResultadoCiclo> {
  const solicitudSiguiente: SolicitudSiguienteComanda = opciones.leaseSegundos
    ? { leaseSegundos: opciones.leaseSegundos }
    : {};
  const { comanda } = await reservarSiguienteComandaApi(
    opciones,
    solicitudSiguiente,
  );
  if (!comanda) return { procesada: false };

  const bytes = formatearComanda(comanda, {
    papel: opciones.papel ?? 80,
    zonaHoraria: opciones.zonaHoraria ?? "America/Santiago",
  });

  const envio = await opciones.destino.enviar(bytes);

  const solicitudReporte: SolicitudReportarComanda = {
    resultado: envio.resultado,
    ...(envio.error ? { error: envio.error } : {}),
  };
  const { comanda: confirmada } = await reportarResultadoComandaApi(
    opciones,
    comanda.id,
    solicitudReporte,
  );

  return {
    procesada: true,
    comandaId: confirmada.id,
    pedidoId: confirmada.pedidoId,
    resultado: envio.resultado,
    error: envio.error,
  };
}

function esperar(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", alAbortar);
      resolve();
    }, ms);
    const alAbortar = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", alAbortar, { once: true });
  });
}

function calcularBackoffMs(
  intervaloMs: number,
  fallosConsecutivos: number,
  maxMs: number,
): number {
  return Math.min(maxMs, intervaloMs * 2 ** fallosConsecutivos);
}

function resolverDestinoEfectivo(
  sync: RespuestaSincronizarConector,
  politicaDestino: PoliticaDestinoImpresion,
):
  | { estado: "activo"; destino: ConfigDestino }
  | { estado: "inactivo"; motivo: string } {
  if (sync.configuracion === null) {
    return {
      estado: "inactivo",
      motivo: "Esperando configuración de impresora desde /admin",
    };
  }
  if (!sync.configuracion.activa) {
    return {
      estado: "inactivo",
      motivo: "Impresión desactivada desde administración",
    };
  }
  if (!sync.configuracion.host) {
    return {
      estado: "inactivo",
      motivo: "Impresión sin dirección IP configurada",
    };
  }
  const validacion = validarDestinoImpresion(
    sync.configuracion.host,
    sync.configuracion.puerto,
    politicaDestino,
  );
  if (!validacion.ok) {
    return {
      estado: "inactivo",
      motivo: `Destino configurado rechazado por política local: ${validacion.error}`,
    };
  }
  return {
    estado: "activo",
    destino: {
      host: validacion.host,
      port: validacion.puerto,
      papel: sync.configuracion.papel,
    },
  };
}

export async function ejecutarServicioImpresion(
  opciones:
    | (OpcionesWorker & {
        intervaloMs?: number;
        signal?: AbortSignal;
        log?: (msg: string) => void;
      })
    | OpcionesServicioDinamico,
): Promise<void> {
  const intervaloMs = opciones.intervaloMs ?? 1500;
  const log = opciones.log ?? console.log;
  let fallosConsecutivos = 0;

  async function manejarResultadoCiclo(
    ciclo: ResultadoCiclo,
    maxBackoffMs: number,
  ): Promise<void> {
    if (!ciclo.procesada) {
      fallosConsecutivos = 0;
      await esperar(intervaloMs, opciones.signal);
      return;
    }

    if (ciclo.resultado === "impresa") {
      fallosConsecutivos = 0;
      log(`Comanda ${ciclo.comandaId} impresa`);
      return;
    }

    fallosConsecutivos++;
    log(
      `Comanda ${ciclo.comandaId}: ${ciclo.resultado}${ciclo.error ? ` (${ciclo.error})` : ""}`,
    );
    await esperar(
      calcularBackoffMs(intervaloMs, fallosConsecutivos, maxBackoffMs),
      opciones.signal,
    );
  }

  async function manejarErrorCiclo(err: unknown): Promise<void> {
    fallosConsecutivos++;
    const msg = err instanceof Error ? err.message : String(err);
    log(`Error de ciclo de impresión: ${msg}`);
    await esperar(
      calcularBackoffMs(intervaloMs, fallosConsecutivos, 15_000),
      opciones.signal,
    );
  }

  if ("destino" in opciones) {
    while (!opciones.signal?.aborted) {
      try {
        const ciclo = await procesarSiguiente(opciones);
        await manejarResultadoCiclo(ciclo, 15_000);
      } catch (err) {
        await manejarErrorCiclo(err);
      }
    }
    return;
  }

  let ultimoEstadoLog = "";
  const fabricaDestino = opciones.crearDestino ?? crearDestinoTcp;

  while (!opciones.signal?.aborted) {
    try {
      const sync = await sincronizarConApi({
        apiUrl: opciones.apiUrl,
        token: opciones.token,
        fetchFn: opciones.fetchFn,
      });

      if (sync.prueba) {
        const resPrueba = await ejecutarPruebaImpresion(sync.prueba, {
          apiUrl: opciones.apiUrl,
          token: opciones.token,
          politicaDestino: opciones.politicaDestino,
          zonaHoraria: opciones.zonaHoraria,
          fetchFn: opciones.fetchFn,
          crearDestino: fabricaDestino,
        });
        log(
          `Prueba (${sync.prueba.tipo}) ${sync.prueba.id}: ${resPrueba.ok ? "ok" : "fallo"} (${resPrueba.mensaje})`,
        );
        fallosConsecutivos = 0;
        continue;
      }

      const efectivo = resolverDestinoEfectivo(sync, opciones.politicaDestino);

      if (efectivo.estado === "inactivo") {
        if (ultimoEstadoLog !== efectivo.motivo) {
          ultimoEstadoLog = efectivo.motivo;
          log(efectivo.motivo);
        }
        fallosConsecutivos = 0;
        await esperar(intervaloMs, opciones.signal);
        continue;
      }

      const claveDestino = `${efectivo.destino.host}:${efectivo.destino.port}:${efectivo.destino.papel}`;
      if (ultimoEstadoLog !== claveDestino) {
        ultimoEstadoLog = claveDestino;
        log(
          `Destino activo: TCP ${efectivo.destino.host}:${efectivo.destino.port} (${efectivo.destino.papel} mm)`,
        );
      }

      const destino = fabricaDestino({
        host: efectivo.destino.host,
        port: efectivo.destino.port,
        politicaDestino: opciones.politicaDestino,
      });

      const ciclo = await procesarSiguiente({
        apiUrl: opciones.apiUrl,
        token: opciones.token,
        destino,
        papel: efectivo.destino.papel,
        zonaHoraria: opciones.zonaHoraria,
        leaseSegundos: opciones.leaseSegundos,
        fetchFn: opciones.fetchFn,
      });

      await manejarResultadoCiclo(ciclo, 5_000);
    } catch (err) {
      await manejarErrorCiclo(err);
    }
  }
}
