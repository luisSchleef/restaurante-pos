import {
  parsearRespuestaErrorApi,
  validarDestinoImpresion,
  type PoliticaDestinoImpresion,
  type RespuestaReportarComanda,
  type RespuestaReportarPruebaImpresion,
  type RespuestaSiguienteComanda,
  type RespuestaSincronizarConector,
  type ResultadoReporteComanda,
  type SolicitudReportarComanda,
  type SolicitudReportarPruebaImpresion,
  type SolicitudSiguienteComanda,
  type TrabajoPruebaImpresion,
} from "@mesa-pos/contracts";
import type { ConfigDestino } from "./config";
import { formatearComanda, formatearTicketPrueba } from "./escpos";
import { crearDestinoTcp, type DestinoImpresion } from "./transporte";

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

function headersConector(token: string) {
  return {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "x-mesa-anulaciones": "1",
  };
}

export async function sincronizarConApi(opciones: {
  apiUrl: string;
  token: string;
  fetchFn?: typeof fetch;
}): Promise<RespuestaSincronizarConector> {
  const base = opciones.apiUrl.replace(/\/+$/, "");
  const fetchFn = opciones.fetchFn ?? fetch;

  const res = await fetchFn(`${base}/api/impresion/sincronizar`, {
    method: "POST",
    headers: headersConector(opciones.token),
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(8000),
  });

  if (!res.ok) {
    const cuerpo = parsearRespuestaErrorApi(await res.json().catch(() => null));
    throw new Error(
      cuerpo?.error || `Error al sincronizar conector (HTTP ${res.status})`,
    );
  }

  return (await res.json()) as RespuestaSincronizarConector;
}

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
  const base = opciones.apiUrl.replace(/\/+$/, "");
  const fetchFn = opciones.fetchFn ?? fetch;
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

  const solicitudReporte: SolicitudReportarPruebaImpresion = {
    ok: resultado.ok,
    mensaje: resultado.mensaje,
  };

  const resRep = await fetchFn(
    `${base}/api/impresion/pruebas/${encodeURIComponent(prueba.id)}/resultado`,
    {
      method: "POST",
      headers: headersConector(opciones.token),
      body: JSON.stringify(solicitudReporte),
      signal: AbortSignal.timeout(8000),
    },
  );

  if (!resRep.ok) {
    const cuerpo = parsearRespuestaErrorApi(
      await resRep.json().catch(() => null),
    );
    throw new Error(
      cuerpo?.error ||
        `No se pudo reportar resultado de prueba (HTTP ${resRep.status})`,
    );
  }

  const { prueba: confirmada } =
    (await resRep.json()) as RespuestaReportarPruebaImpresion;
  return {
    ok: confirmada.ok,
    mensaje: confirmada.mensaje ?? resultado.mensaje,
  };
}

export async function procesarSiguiente(
  opciones: OpcionesWorker,
): Promise<ResultadoCiclo> {
  const base = opciones.apiUrl.replace(/\/+$/, "");
  const fetchFn = opciones.fetchFn ?? fetch;
  const headers = headersConector(opciones.token);

  const solicitudSiguiente: SolicitudSiguienteComanda = opciones.leaseSegundos
    ? { leaseSegundos: opciones.leaseSegundos }
    : {};
  const resSig = await fetchFn(`${base}/api/impresion/siguiente`, {
    method: "POST",
    headers,
    body: JSON.stringify(solicitudSiguiente),
    signal: AbortSignal.timeout(8000),
  });

  if (!resSig.ok) {
    const cuerpo = parsearRespuestaErrorApi(
      await resSig.json().catch(() => null),
    );
    throw new Error(
      cuerpo?.error || `Error al consultar cola (HTTP ${resSig.status})`,
    );
  }

  const { comanda } = (await resSig.json()) as RespuestaSiguienteComanda;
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
  const resRep = await fetchFn(
    `${base}/api/impresion/${encodeURIComponent(comanda.id)}/resultado`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(solicitudReporte),
      signal: AbortSignal.timeout(8000),
    },
  );

  if (!resRep.ok) {
    const cuerpo = parsearRespuestaErrorApi(
      await resRep.json().catch(() => null),
    );
    throw new Error(
      cuerpo?.error || `No se pudo confirmar resultado (HTTP ${resRep.status})`,
    );
  }

  const { comanda: confirmada } =
    (await resRep.json()) as RespuestaReportarComanda;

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

function resolverDestinoEfectivo(
  sync: RespuestaSincronizarConector,
  politicaDestino: PoliticaDestinoImpresion,
):
  | { estado: "activo"; destino: ConfigDestino }
  | { estado: "inactivo"; motivo: string } {
  if (sync.configuracion !== null) {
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

  return {
    estado: "inactivo",
    motivo: "Esperando configuración de impresora desde /admin",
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

  if ("destino" in opciones) {
    while (!opciones.signal?.aborted) {
      try {
        const ciclo = await procesarSiguiente(opciones);
        if (!ciclo.procesada) {
          fallosConsecutivos = 0;
          await esperar(intervaloMs, opciones.signal);
          continue;
        }

        if (ciclo.resultado === "impresa") {
          fallosConsecutivos = 0;
          log(`Comanda ${ciclo.comandaId} impresa`);
          continue;
        }

        fallosConsecutivos++;
        log(
          `Comanda ${ciclo.comandaId}: ${ciclo.resultado}${ciclo.error ? ` (${ciclo.error})` : ""}`,
        );
        const espera = Math.min(15_000, intervaloMs * 2 ** fallosConsecutivos);
        await esperar(espera, opciones.signal);
      } catch (err) {
        fallosConsecutivos++;
        const msg = err instanceof Error ? err.message : String(err);
        log(`Error de ciclo de impresión: ${msg}`);
        const espera = Math.min(15_000, intervaloMs * 2 ** fallosConsecutivos);
        await esperar(espera, opciones.signal);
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

      if (!ciclo.procesada) {
        fallosConsecutivos = 0;
        await esperar(intervaloMs, opciones.signal);
        continue;
      }

      if (ciclo.resultado === "impresa") {
        fallosConsecutivos = 0;
        log(`Comanda ${ciclo.comandaId} impresa`);
        continue;
      }

      fallosConsecutivos++;
      log(
        `Comanda ${ciclo.comandaId}: ${ciclo.resultado}${ciclo.error ? ` (${ciclo.error})` : ""}`,
      );
      const espera = Math.min(5_000, intervaloMs * 2 ** fallosConsecutivos);
      await esperar(espera, opciones.signal);
    } catch (err) {
      fallosConsecutivos++;
      const msg = err instanceof Error ? err.message : String(err);
      log(`Error de ciclo de impresión: ${msg}`);
      const espera = Math.min(15_000, intervaloMs * 2 ** fallosConsecutivos);
      await esperar(espera, opciones.signal);
    }
  }
}
