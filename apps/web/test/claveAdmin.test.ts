import { describe, expect, test } from "bun:test";
import { LIMITES_CONTRATO } from "@mesa-pos/contracts";
import { validarFormularioClaveAdmin } from "@/features/admin/componentes/SeccionConfiguracion";

describe("Validación de formulario de cambio de contraseña de administración", () => {
  test("rechaza contraseña actual vacía pero admite claves actuales mayores a 128 caracteres", () => {
    expect(validarFormularioClaveAdmin("", "nuevaClave1", "nuevaClave1")).toBe(
      "Ingresa tu contraseña actual",
    );
    expect(
      validarFormularioClaveAdmin(
        "x".repeat(LIMITES_CONTRATO.claveAdminMax + 32),
        "nuevaClave1",
        "nuevaClave1",
      ),
    ).toBeNull();
  });

  test("exige nueva contraseña no vacía y dentro del rango permitido", () => {
    const esperado = `La nueva contraseña debe tener entre ${LIMITES_CONTRATO.claveAdminMin} y ${LIMITES_CONTRATO.claveAdminMax} caracteres`;
    expect(validarFormularioClaveAdmin("admin1234", "1234567", "1234567")).toBe(
      esperado,
    );
    expect(
      validarFormularioClaveAdmin("admin1234", "        ", "        "),
    ).toBe(esperado);
    expect(
      validarFormularioClaveAdmin(
        "admin1234",
        "a".repeat(LIMITES_CONTRATO.claveAdminMax + 1),
        "a".repeat(LIMITES_CONTRATO.claveAdminMax + 1),
      ),
    ).toBe(esperado);
  });

  test("rechaza repetir la contraseña actual o confirmación distinta", () => {
    expect(
      validarFormularioClaveAdmin("admin1234", "admin1234", "admin1234"),
    ).toBe("La nueva contraseña debe ser distinta a la actual");
    expect(
      validarFormularioClaveAdmin("admin1234", "nuevaClave2026", "otraClave"),
    ).toBe("La confirmación no coincide con la nueva contraseña");
  });

  test("acepta una contraseña válida con confirmación coincidente", () => {
    expect(
      validarFormularioClaveAdmin(
        "admin1234",
        "nuevaClave2026",
        "nuevaClave2026",
      ),
    ).toBeNull();
    expect(
      validarFormularioClaveAdmin(
        "admin1234",
        "clave con espacios",
        "clave con espacios",
      ),
    ).toBeNull();
  });
});
