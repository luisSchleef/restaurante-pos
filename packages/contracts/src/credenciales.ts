export const CREDENCIALES_DEV = {
  IMPRESORA_TOKEN: "impresion_dev_token",
  POSTGRES_PASSWORD: "mesa_pos_dev",
  PIN_PEPPER: "mesa_pos_pin_pepper_dev",
  SEED_ADMIN_PASSWORD: "admin1234",
  SEED_MESERO_PIN: "1111",
} as const;

export function rechazarCredencialDesarrollo(
  nombre: keyof typeof CREDENCIALES_DEV | "DATABASE_URL",
  valor: string | undefined,
): void {
  const clave = nombre === "DATABASE_URL" ? "POSTGRES_PASSWORD" : nombre;
  const secreto = valor?.trim().toLowerCase();
  if (!secreto) return;
  if (secreto === CREDENCIALES_DEV[clave]) {
    throw new Error(
      `${nombre} no puede usar una credencial de desarrollo en producción`,
    );
  }
}
