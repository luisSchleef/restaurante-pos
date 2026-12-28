import type { TSchema } from "elysia";

type EsCompatibleExacto<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : false
  : false;

export function esquemaBody<Contrato>() {
  return <S extends TSchema>(
    esquema: EsCompatibleExacto<S["static"], Contrato> extends true
      ? S
      : [
          "El esquema de validación no coincide con el contrato",
          S["static"],
          Contrato,
        ],
  ): S => esquema as S;
}

export function respuestaContrato<Contrato>(valor: Contrato): Contrato {
  return valor;
}
