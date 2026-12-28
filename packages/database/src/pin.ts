import { createHmac } from "node:crypto";

import {
  CREDENCIALES_DEV,
  rechazarCredencialDesarrollo,
} from "@mesa-pos/contracts/credenciales";

export const PIN_PEPPER_DEV: string = CREDENCIALES_DEV.PIN_PEPPER;
export const LONGITUD_MIN_PIN_PEPPER = 16;

const DOMINIO_CLAVE_PIN = "mesa-pos:pin-key-id:v1";
const DOMINIO_INDICE_PIN = "mesa-pos:pin:v1:";

export function validarPinPepperProduccion(valor: string | undefined): string {
  const limpio = valor?.trim() || "";
  if (!limpio) {
    throw new Error("Falta PIN_PEPPER en producción");
  }
  rechazarCredencialDesarrollo("PIN_PEPPER", limpio);
  if (limpio.length < LONGITUD_MIN_PIN_PEPPER) {
    throw new Error(
      `PIN_PEPPER debe tener al menos ${LONGITUD_MIN_PIN_PEPPER} caracteres en producción`,
    );
  }
  return limpio;
}

export function prefijoClavePin(pepper: string): string {
  return createHmac("sha256", pepper)
    .update(DOMINIO_CLAVE_PIN)
    .digest("hex")
    .slice(0, 16);
}

export function patronPrefijoPin(pepper: string): string {
  return `${prefijoClavePin(pepper)}:%`;
}

export function calcularIndicePin(pin: string, pepper: string): string {
  const prefijo = prefijoClavePin(pepper);
  const mac = createHmac("sha256", pepper)
    .update(`${DOMINIO_INDICE_PIN}${pin}`)
    .digest("hex");
  return `${prefijo}:${mac}`;
}
