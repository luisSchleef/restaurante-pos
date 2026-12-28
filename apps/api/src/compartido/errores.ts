export type EstadoErrorHttp = 400 | 401 | 403 | 404 | 409 | 503;

export class ErrorApi extends Error {
  constructor(
    readonly estadoHttp: EstadoErrorHttp,
    mensaje: string,
    readonly codigo?: string,
  ) {
    super(mensaje);
    this.name = "ErrorApi";
  }
}

export function esCodigoPg(err: unknown, codigo: string): boolean {
  if (typeof err !== "object" || err === null) return false;
  const e = err as { code?: unknown; cause?: { code?: unknown } };
  return e.code === codigo || e.cause?.code === codigo;
}

export function esErrorUnicoPg(err: unknown): boolean {
  return esCodigoPg(err, "23505");
}
