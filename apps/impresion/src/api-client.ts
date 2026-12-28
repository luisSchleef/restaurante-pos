import {
  parsearRespuestaErrorApi,
  type RespuestaReportarComanda,
  type RespuestaReportarPruebaImpresion,
  type RespuestaSiguienteComanda,
  type RespuestaSincronizarConector,
  type SolicitudReportarComanda,
  type SolicitudReportarPruebaImpresion,
  type SolicitudSiguienteComanda,
} from "@mesa-pos/contracts";

const CONNECTOR_HTTP_TIMEOUT_MS = 8000;

export type ConnectorRequestOptions = {
  apiUrl: string;
  token: string;
  fetchFn?: typeof fetch;
};

function connectorHeaders(token: string) {
  return {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    "x-mesa-anulaciones": "1",
  };
}

async function postConnectorJson<TResponse>(
  opciones: ConnectorRequestOptions,
  ruta: string,
  payload: unknown,
  mensajeErrorPorDefecto: (status: number) => string,
): Promise<TResponse> {
  const base = opciones.apiUrl.replace(/\/+$/, "");
  const fetchFn = opciones.fetchFn ?? fetch;

  const res = await fetchFn(`${base}${ruta}`, {
    method: "POST",
    headers: connectorHeaders(opciones.token),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(CONNECTOR_HTTP_TIMEOUT_MS),
  });

  if (!res.ok) {
    const cuerpo = parsearRespuestaErrorApi(await res.json().catch(() => null));
    throw new Error(cuerpo?.error || mensajeErrorPorDefecto(res.status));
  }

  return (await res.json()) as TResponse;
}

export function sincronizarConApi(
  opciones: ConnectorRequestOptions,
): Promise<RespuestaSincronizarConector> {
  return postConnectorJson<RespuestaSincronizarConector>(
    opciones,
    "/api/impresion/sincronizar",
    {},
    (status) => `Error al sincronizar conector (HTTP ${status})`,
  );
}

export function reportarResultadoPruebaApi(
  opciones: ConnectorRequestOptions,
  pruebaId: string,
  solicitud: SolicitudReportarPruebaImpresion,
): Promise<RespuestaReportarPruebaImpresion> {
  return postConnectorJson<RespuestaReportarPruebaImpresion>(
    opciones,
    `/api/impresion/pruebas/${encodeURIComponent(pruebaId)}/resultado`,
    solicitud,
    (status) => `No se pudo reportar resultado de prueba (HTTP ${status})`,
  );
}

export function reservarSiguienteComandaApi(
  opciones: ConnectorRequestOptions,
  solicitud: SolicitudSiguienteComanda,
): Promise<RespuestaSiguienteComanda> {
  return postConnectorJson<RespuestaSiguienteComanda>(
    opciones,
    "/api/impresion/siguiente",
    solicitud,
    (status) => `Error al consultar cola (HTTP ${status})`,
  );
}

export function reportarResultadoComandaApi(
  opciones: ConnectorRequestOptions,
  comandaId: string,
  solicitud: SolicitudReportarComanda,
): Promise<RespuestaReportarComanda> {
  return postConnectorJson<RespuestaReportarComanda>(
    opciones,
    `/api/impresion/${encodeURIComponent(comandaId)}/resultado`,
    solicitud,
    (status) => `No se pudo confirmar resultado (HTTP ${status})`,
  );
}
