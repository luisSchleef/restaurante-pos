import { describe, expect, test } from "bun:test";
import { construirEntornoE2e } from "./test-e2e";

describe("Lanzador E2E", () => {
  const url = "postgresql://mesa_pos_e2e:mesa_pos_e2e@127.0.0.1:45345/e2e";

  test("preserva y limpia PLAYWRIGHT_BROWSER_PATH manual", () => {
    const conManual = construirEntornoE2e(url, 38901, {
      PLAYWRIGHT_BROWSER_PATH: "  /opt/chrome  ",
    });
    expect(conManual.PLAYWRIGHT_BROWSER_PATH).toBe("/opt/chrome");
  });

  test("deja PLAYWRIGHT_BROWSER_PATH vacío para delegar Chromium a Playwright", () => {
    const sinVar = construirEntornoE2e(url, 38901, {});
    expect(sinVar.PLAYWRIGHT_BROWSER_PATH).toBe("");

    const enBlanco = construirEntornoE2e(url, 38901, {
      PLAYWRIGHT_BROWSER_PATH: "   ",
    });
    expect(enBlanco.PLAYWRIGHT_BROWSER_PATH).toBe("");
  });
});
