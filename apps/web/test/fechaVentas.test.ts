import { describe, expect, test } from "bun:test";
import { hoyLocal, msHastaProximoChequeoDia } from "../src/shared/lib/formato";

describe("fecha de ventas en zona horaria del restaurante", () => {
  test("hoyLocal usa la zona del restaurante aunque difiera de UTC o del navegador", () => {
    // 2026-12-27 01:30 UTC es 2026-12-26 22:30 en America/Santiago y 2026-12-27 10:30 en Asia/Tokyo
    const instante = new Date("2026-12-27T01:30:00.000Z");

    expect(hoyLocal("America/Santiago", instante)).toBe("2026-12-26");
    expect(hoyLocal("Asia/Tokyo", instante)).toBe("2026-12-27");
    expect(hoyLocal("UTC", instante)).toBe("2026-12-27");
  });

  test("hoyLocal refleja el cambio de día exacto en la zona del restaurante", () => {
    // En America/Santiago (UTC-3 en diciembre), medianoche es 03:00:00Z
    const antes = new Date("2026-12-27T02:59:59.000Z");
    const despues = new Date("2026-12-27T03:00:00.000Z");

    expect(hoyLocal("America/Santiago", antes)).toBe("2026-12-26");
    expect(hoyLocal("America/Santiago", despues)).toBe("2026-12-27");
  });

  test("hoyLocal tolera una zona horaria inválida sin lanzar", () => {
    expect(() =>
      hoyLocal("Zona/Invalida", new Date("2026-12-27T12:00:00.000Z")),
    ).not.toThrow();
  });

  test("msHastaProximoChequeoDia apunta cerca de medianoche y acota a 60s lejos de ella", () => {
    // 23:59:55.000 en America/Santiago (UTC-3) = 02:59:55.000Z -> faltan 5s (+50ms)
    const cincoSegAntes = new Date("2026-12-27T02:59:55.000Z");
    expect(msHastaProximoChequeoDia("America/Santiago", cincoSegAntes)).toBe(
      5_050,
    );

    // 15:00:00 en America/Santiago -> acotado a 60s
    const tarde = new Date("2026-12-27T18:00:00.000Z");
    expect(msHastaProximoChequeoDia("America/Santiago", tarde)).toBe(60_000);
  });
});
