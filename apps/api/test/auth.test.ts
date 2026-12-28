import { describe, expect, test } from "bun:test";
import {
  calcularIndicePin,
  patronPrefijoPin,
  PIN_PEPPER_DEV,
  prefijoClavePin,
  type Database,
} from "@mesa-pos/database";
import { ipCliente, verificarOrigen } from "../src/compartido/seguridad";
import { resolverConfigApp, validarEntornoProduccion } from "../src/config";
import {
  crearLimitadorIntentos,
  leerCookieSesion,
  NOMBRE_COOKIE,
  serializarCookieSesion,
} from "../src/modulos/auth";

describe("cookies de sesión: lectura, prioridad y serialización", () => {
  test("usa mesa_pos_sesion como única cookie de sesión", () => {
    expect(NOMBRE_COOKIE).toBe("mesa_pos_sesion");
  });

  test("lee mesa_pos_sesion ignorando cookies ajenas y rechaza valores vacíos o malformados", () => {
    expect(leerCookieSesion(null)).toBeNull();
    expect(leerCookieSesion("")).toBeNull();
    expect(leerCookieSesion("   ")).toBeNull();
    expect(leerCookieSesion("otra=1")).toBeNull();
    expect(leerCookieSesion("sesion_ajena=abc")).toBeNull();
    expect(leerCookieSesion("mesa_pos_sesion_extra=1")).toBeNull();
    expect(leerCookieSesion("fragmento_sin_igual")).toBeNull();

    expect(leerCookieSesion("mesa_pos_sesion=actual")).toBe("actual");
    expect(leerCookieSesion("otra=ajeno; mesa_pos_sesion=actual")).toBe(
      "actual",
    );
    expect(leerCookieSesion("mesa_pos_sesion=actual; otra=ajeno")).toBe(
      "actual",
    );
    expect(
      leerCookieSesion("fragmento; otra=1; mesa_pos_sesion=a%2Fb%3Dc; fin=2"),
    ).toBe("a/b=c");
    expect(leerCookieSesion("mesa_pos_sesion=abc=def")).toBe("abc=def");
    expect(
      leerCookieSesion(" otra=1 ;  mesa_pos_sesion = tok1 ; tema=claro "),
    ).toBe("tok1");

    // Vacío o malformado siempre devuelve null, incluso acompañado de cookies ajenas o duplicadas
    expect(leerCookieSesion("mesa_pos_sesion=")).toBeNull();
    expect(leerCookieSesion("mesa_pos_sesion=   ")).toBeNull();
    expect(leerCookieSesion("mesa_pos_sesion=%E0%A4%A")).toBeNull();
    expect(leerCookieSesion("mesa_pos_sesion=; otra=ajeno")).toBeNull();
    expect(leerCookieSesion("otra=ajeno; mesa_pos_sesion=")).toBeNull();
    expect(leerCookieSesion("mesa_pos_sesion=%E0%A4%A; otra=ajeno")).toBeNull();
    expect(leerCookieSesion("otra=ajeno; mesa_pos_sesion=%E0%A4%A")).toBeNull();
    expect(
      leerCookieSesion("mesa_pos_sesion=; mesa_pos_sesion=respaldo"),
    ).toBeNull();
    expect(
      leerCookieSesion("mesa_pos_sesion=%E0%A4%A; mesa_pos_sesion=respaldo"),
    ).toBeNull();
  });

  test("serializa emisión y limpieza únicamente para mesa_pos_sesion respetando Secure", () => {
    const emitidaHttp = serializarCookieSesion("tok/1", {
      maxAge: 3600,
      secure: false,
    });
    expect(emitidaHttp).toBe(
      "mesa_pos_sesion=tok%2F1; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600",
    );

    const emitidaHttps = serializarCookieSesion("tok/1", {
      maxAge: 3600,
      secure: true,
    });
    expect(emitidaHttps).toBe(
      "mesa_pos_sesion=tok%2F1; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600; Secure",
    );

    expect(serializarCookieSesion("", { maxAge: 0, secure: false })).toBe(
      "mesa_pos_sesion=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
    );
    expect(serializarCookieSesion("", { maxAge: 0, secure: true })).toBe(
      "mesa_pos_sesion=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
    );
  });

  test("resolverConfigApp exige cookie segura en producción incluso si COOKIE_SECURE está vacío", () => {
    const dbFalsa = {} as Database;
    expect(
      resolverConfigApp({ db: dbFalsa }, { NODE_ENV: "production" })
        .exigirCookieSegura,
    ).toBe(true);
    expect(
      resolverConfigApp(
        { db: dbFalsa },
        { NODE_ENV: "production", COOKIE_SECURE: "" },
      ).exigirCookieSegura,
    ).toBe(true);
    expect(
      resolverConfigApp(
        { db: dbFalsa },
        { NODE_ENV: "production", COOKIE_SECURE: "   " },
      ).exigirCookieSegura,
    ).toBe(true);
    expect(resolverConfigApp({ db: dbFalsa }, {}).exigirCookieSegura).toBe(
      false,
    );
    expect(
      resolverConfigApp({ db: dbFalsa }, { COOKIE_SECURE: "true" })
        .exigirCookieSegura,
    ).toBe(true);
  });

  test("validarEntornoProduccion exige secretos reales en producción sin bloquear desarrollo", () => {
    expect(() => validarEntornoProduccion({})).not.toThrow();
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "development",
        IMPRESORA_TOKEN: "impresion_dev_token",
        POSTGRES_PASSWORD: "mesa_pos_dev",
      }),
    ).not.toThrow();

    expect(() => validarEntornoProduccion({ NODE_ENV: "production" })).toThrow(
      "IMPRESORA_TOKEN",
    );
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "impresion_dev_token",
      }),
    ).toThrow("demostración");
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "tok-prod-real-987654",
        POSTGRES_PASSWORD: "mesa_pos_dev",
      }),
    ).toThrow("demostración");
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "tok-prod-real-987654",
        DATABASE_URL: "postgresql://mesa_pos:mesa_pos_dev@db:5432/mesa_pos",
      }),
    ).toThrow("demostración");
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "tok-prod-real-987654",
        POSTGRES_PASSWORD: "clave-prod-fuerte",
        DATABASE_URL:
          "postgresql://mesa_pos:clave-prod-fuerte@db:5432/mesa_pos",
      }),
    ).toThrow("PIN_PEPPER");
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "tok-prod-real-987654",
        POSTGRES_PASSWORD: "clave-prod-fuerte",
        PIN_PEPPER: PIN_PEPPER_DEV,
      }),
    ).toThrow("demostración");
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "tok-prod-real-987654",
        POSTGRES_PASSWORD: "clave-prod-fuerte",
        PIN_PEPPER: "corto",
      }),
    ).toThrow("16 caracteres");
    expect(() =>
      validarEntornoProduccion({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "tok-prod-real-987654",
        POSTGRES_PASSWORD: "clave-prod-fuerte",
        DATABASE_URL:
          "postgresql://mesa_pos:clave-prod-fuerte@db:5432/mesa_pos",
        PIN_PEPPER: "pepper-produccion-seguro-0123456789",
      }),
    ).not.toThrow();
  });

  test("calcularIndicePin usa HMAC con clave separada, cambia con la clave y nunca expone secretos", () => {
    const pepperA = "pepper-secreto-alpha-1234567890";
    const pepperB = "pepper-secreto-beta-0987654321";

    const idxA1 = calcularIndicePin("4829", pepperA);
    const idxA2 = calcularIndicePin("4829", pepperA);
    const idxB = calcularIndicePin("4829", pepperB);
    const idxOtroPin = calcularIndicePin("4830", pepperA);

    expect(idxA1).toBe(idxA2);
    expect(idxA1).not.toBe(idxB);
    expect(idxA1).not.toBe(idxOtroPin);
    expect(idxA1.startsWith(`${prefijoClavePin(pepperA)}:`)).toBe(true);
    expect(patronPrefijoPin(pepperA)).toBe(`${prefijoClavePin(pepperA)}:%`);
    expect(idxB.startsWith(`${prefijoClavePin(pepperB)}:`)).toBe(true);
    expect(prefijoClavePin(pepperA)).not.toBe(prefijoClavePin(pepperB));
    expect(idxA1).not.toContain("4829");
    expect(idxA1).not.toContain(pepperA);

    const dbFalsa = {} as Database;
    expect(resolverConfigApp({ db: dbFalsa }, {}).pinPepper).toBe(
      PIN_PEPPER_DEV,
    );
    expect(
      resolverConfigApp({ db: dbFalsa }, { PIN_PEPPER: pepperA }).pinPepper,
    ).toBe(pepperA);
  });

  test("ipCliente valida IP y solo usa el último salto válido de X-Forwarded-For con TRUST_PROXY", () => {
    const reqSpoof = new Request("http://localhost/api/auth/pin", {
      headers: {
        "cf-connecting-ip": "1.1.1.1",
        "x-forwarded-for": "2.2.2.2, 3.3.3.3",
        "x-real-ip": "4.4.4.4",
      },
    });
    expect(ipCliente(reqSpoof, { ipConexion: "192.168.1.50" })).toBe(
      "192.168.1.50",
    );
    expect(ipCliente(reqSpoof)).toBe("local");

    // Incluso con confiarEnProxy=true ignora CF-Connecting-IP y X-Real-IP y toma el último salto de XFF.
    expect(
      ipCliente(reqSpoof, { confiarEnProxy: true, ipConexion: "127.0.0.1" }),
    ).toBe("3.3.3.3");

    const reqSoloCfYReal = new Request("http://localhost/api/auth/pin", {
      headers: {
        "cf-connecting-ip": "1.1.1.1",
        "x-real-ip": "4.4.4.4",
      },
    });
    expect(
      ipCliente(reqSoloCfYReal, {
        confiarEnProxy: true,
        ipConexion: "10.0.0.2",
      }),
    ).toBe("10.0.0.2");

    const reqIpv6 = new Request("http://localhost/api/auth/pin", {
      headers: { "x-forwarded-for": "9.9.9.9, 2001:db8::1" },
    });
    expect(ipCliente(reqIpv6, { confiarEnProxy: true })).toBe("2001:db8::1");

    // Si el último valor de XFF no es una IP válida, no retrocede a valores previos del cliente.
    const reqInvalida = new Request("http://localhost/api/auth/pin", {
      headers: { "x-forwarded-for": "10.0.0.5, no-es-ip" },
    });
    expect(
      ipCliente(reqInvalida, { confiarEnProxy: true, ipConexion: "10.0.0.9" }),
    ).toBe("10.0.0.9");

    const reqLarga = new Request("http://localhost/api/auth/pin", {
      headers: { "x-forwarded-for": "a".repeat(200) },
    });
    expect(ipCliente(reqLarga, { confiarEnProxy: true })).toBe("local");
  });

  test("verificarOrigen valida sec-fetch-site, origen permitido y mismo host", () => {
    const permitidos = new Set(["https://mesa.ejemplo.cl"]);

    expect(() =>
      verificarOrigen(
        new Request("http://localhost/api/mesas", {
          headers: { "sec-fetch-site": "cross-site" },
        }),
        permitidos,
      ),
    ).toThrow("Origen no permitido");

    expect(() =>
      verificarOrigen(
        new Request("http://localhost/api/mesas", {
          headers: { origin: "https://evil.test", host: "localhost" },
        }),
        permitidos,
      ),
    ).toThrow("Origen no permitido");

    expect(() =>
      verificarOrigen(
        new Request("http://localhost/api/mesas", {
          headers: { origin: "not-a-url", host: "localhost" },
        }),
        permitidos,
      ),
    ).toThrow("Origen no permitido");

    expect(() =>
      verificarOrigen(
        new Request("http://localhost/api/mesas", {
          headers: { origin: "https://mesa.ejemplo.cl", host: "localhost" },
        }),
        permitidos,
      ),
    ).not.toThrow();

    expect(() =>
      verificarOrigen(
        new Request("http://localhost/api/mesas", {
          headers: { origin: "http://localhost", host: "localhost" },
        }),
        permitidos,
      ),
    ).not.toThrow();

    expect(() =>
      verificarOrigen(new Request("http://localhost/api/mesas"), permitidos),
    ).not.toThrow();
  });

  test("crearLimitadorIntentos aplica backoff exponencial, tope máximo, limpieza y expiración", () => {
    const lim = crearLimitadorIntentos({
      umbral: 3,
      baseMs: 5_000,
      maxMs: 15_000,
      ventanaMs: 60_000,
    });
    const t0 = 1_000_000;

    expect(lim.segundosEspera("k", t0)).toBe(0);
    expect(lim.registrarFallo("k", t0)).toBe(0);
    expect(lim.registrarFallo("k", t0)).toBe(0);
    expect(lim.registrarFallo("k", t0)).toBe(5);
    expect(lim.segundosEspera("k", t0 + 1_000)).toBe(4);
    expect(lim.registrarFallo("k", t0 + 5_000)).toBe(10);
    expect(lim.registrarFallo("k", t0 + 15_000)).toBe(15);
    expect(lim.registrarFallo("k", t0 + 30_000)).toBe(15);

    lim.limpiar("k");
    expect(lim.segundosEspera("k", t0 + 30_000)).toBe(0);

    lim.registrarFallo("exp", t0);
    expect(lim.limpiarExpirados(t0 + 60_000)).toBe(1);
    expect(lim.registrarFallo("exp", t0 + 60_000)).toBe(0);
  });
});
