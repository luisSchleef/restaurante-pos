import { describe, expect, test } from "bun:test";
import { ErrorApi } from "../src/compartido/errores";
import {
  construirRegistroErrorHttp500,
  formatearErrorHttp,
  sanitizarTextoLog,
  type RegistroErrorHttp500,
} from "../src/http/errores";

describe("Registro seguro de errores HTTP 500", () => {
  test("registra contexto útil en 500 sin filtrar credenciales, cookies, query ni cuerpos", () => {
    const registros: RegistroErrorHttp500[] = [];
    const set: { status?: number | string } = {};
    const request = new Request(
      "http://localhost/api/mesas/123/pedidos?token=supersecreto&pin=9876",
      {
        method: "POST",
        headers: {
          cookie: "mesa_pos_sesion=token_sesion_privado",
          authorization: "Bearer secreto_impresora_123",
          "content-type": "application/json",
        },
        body: JSON.stringify({ pin: "9876", clave: "mi_password_privado" }),
      },
    );

    const errorConDatosSensibles = Object.assign(
      new Error(
        "Falló conexión postgres://mesa:clave_db_oculta@db:5432/mesa con Bearer tok_abc123 y mesa_pos_sesion=cookie_oculta pin=4321",
      ),
      {
        code: "08006",
        detail: "Key (token_hash)=(secreto_en_detail) already exists",
        query: "INSERT INTO sesiones VALUES ('secreto_en_query')",
        parameters: ["secreto_en_parametros"],
        body: { pin: "9876", clave: "secreto_en_body" },
        headers: { authorization: "Bearer secreto_en_header" },
        cause: Object.assign(new Error("connection reset"), { code: "57P01" }),
      },
    );

    const respuesta = formatearErrorHttp(
      "UNKNOWN",
      errorConDatosSensibles,
      set,
      {
        request,
        registrar: (entrada) => registros.push(entrada),
      },
    );

    expect(set.status).toBe(500);
    expect(respuesta).toEqual({ error: "Error interno del servidor" });
    expect(registros).toHaveLength(1);

    const entrada = registros[0]!;
    expect(entrada.nivel).toBe("error");
    expect(entrada.evento).toBe("http_500");
    expect(entrada.metodo).toBe("POST");
    expect(entrada.ruta).toBe("/api/mesas/123/pedidos");
    expect(entrada.codigoElysia).toBe("UNKNOWN");
    expect(entrada.error.nombre).toBe("Error");
    expect(entrada.error.codigoPg).toBe("08006");
    expect(entrada.error.causaCodigoPg).toBe("57P01");
    expect(entrada.error.causaNombre).toBe("Error");

    const serializado = JSON.stringify(entrada);
    for (const sensible of [
      "supersecreto",
      "9876",
      "4321",
      "token_sesion_privado",
      "secreto_impresora_123",
      "mi_password_privado",
      "clave_db_oculta",
      "tok_abc123",
      "cookie_oculta",
      "secreto_en_detail",
      "secreto_en_query",
      "secreto_en_parametros",
      "secreto_en_body",
      "secreto_en_header",
    ]) {
      expect(serializado).not.toContain(sensible);
    }
    expect(entrada.error.mensaje).toContain("postgres://***:***@db:5432/mesa");
    expect(entrada.error.mensaje).toContain("Bearer [REDACTED]");
    expect(entrada.error.mensaje).toContain("mesa_pos_sesion=[REDACTED]");
    expect(entrada.error.mensaje).toContain("pin=[REDACTED]");
  });

  test("redacta pares JSON con comillas, variables compuestas con guion bajo, URL sin usuario y errores SQL de Drizzle", () => {
    const jsonSanitizado = sanitizarTextoLog(
      `Payload inválido: {"pin":"9876","clave": "abc_secreta", "claveActual": "vieja_999", "claveNueva": "nueva_888", 'token': 'tok_priv', "pepper": "pep_99", "cookie": "sid_123", "authorization": "Bearer hdr_123"}`,
    );
    for (const secreto of [
      "9876",
      "abc_secreta",
      "vieja_999",
      "nueva_888",
      "tok_priv",
      "pep_99",
      "sid_123",
      "hdr_123",
    ]) {
      expect(jsonSanitizado).not.toContain(secreto);
    }

    const kvClavesAdmin = sanitizarTextoLog(
      `claveActual="secreto actual 1" claveNueva=secreto_nuevo_2 ${JSON.stringify({ payload: JSON.stringify({ claveActual: "doble_vieja", claveNueva: "doble_nueva", usuario: "admin" }) })}`,
    );
    for (const secreto of [
      "secreto actual 1",
      "secreto_nuevo_2",
      "doble_vieja",
      "doble_nueva",
    ]) {
      expect(kvClavesAdmin).not.toContain(secreto);
    }
    expect(kvClavesAdmin).toContain('\\"usuario\\":\\"admin\\"');

    const envSanitizado = sanitizarTextoLog(
      "Env: POSTGRES_PASSWORD=pg_secreto IMPRESORA_TOKEN=imp_tok PIN_PEPPER=pep_srv SEED_ADMIN_PASSWORD=adm_pass SEED_MESERO_PIN=4567",
    );
    for (const secreto of [
      "pg_secreto",
      "imp_tok",
      "pep_srv",
      "adm_pass",
      "4567",
    ]) {
      expect(envSanitizado).not.toContain(secreto);
    }

    const urlSinUsuario = sanitizarTextoLog(
      "No se pudo conectar a postgres://:clave_sin_user@db:5432/mesa",
    );
    expect(urlSinUsuario).not.toContain("clave_sin_user");
    expect(urlSinUsuario).toContain("postgres://***:***@db:5432/mesa");

    const drizzleError = sanitizarTextoLog(
      'Failed query: insert into "usuarios" ("nombre", "credencial_hash") values ($1, $2)\nparams: Ana,$argon2id$hash_privado_999',
    );
    expect(drizzleError).not.toContain("hash_privado_999");
    expect(drizzleError).not.toContain("Ana");
    expect(drizzleError).toBe("Failed query: [SQL REDACTED]");

    const valuesSql = sanitizarTextoLog(
      "Error SQL: INSERT INTO sesiones VALUES ('tok_valor_crudo') params: [1234, 'secreto']",
    );
    expect(valuesSql).not.toContain("tok_valor_crudo");
    expect(valuesSql).not.toContain("1234");
    expect(valuesSql).not.toContain("secreto");
  });

  test("trunca mensajes excesivos y no registra logs 500 para errores 4xx esperados", () => {
    const registros: RegistroErrorHttp500[] = [];
    const registrar = (entrada: RegistroErrorHttp500) =>
      registros.push(entrada);

    const set400: { status?: number | string } = {};
    formatearErrorHttp("VALIDATION", new Error("bad"), set400, { registrar });
    formatearErrorHttp(
      "UNKNOWN",
      new ErrorApi(409, "Conflicto", "CONFLICTO"),
      set400,
      { registrar },
    );
    formatearErrorHttp("UNKNOWN", { cause: { code: "22P02" } }, set400, {
      registrar,
    });
    expect(registros).toHaveLength(0);

    const largo = construirRegistroErrorHttp500(
      "INTERNAL_SERVER_ERROR",
      new Error("x".repeat(500)),
    );
    expect(largo.error.mensaje.length).toBeLessThanOrEqual(301);
    expect(largo.error.mensaje.endsWith("…")).toBe(true);
  });

  test("redacta valores JSON con apóstrofe o comilla doble escapada seguidos de espacio en construirRegistroErrorHttp500", () => {
    const conApostrofe = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        `Payload JSON inválido: ${JSON.stringify({
          password: "fict'uno resto_secreto_apostrofe",
          usuario: "ana",
        })}`,
      ),
    );
    expect(conApostrofe.error.mensaje).not.toContain("fict");
    expect(conApostrofe.error.mensaje).not.toContain("resto_secreto_apostrofe");
    expect(conApostrofe.error.mensaje).toContain('"password": "[REDACTED]"');
    expect(conApostrofe.error.mensaje).toContain('"usuario":"ana"');

    const conComillaEscapada = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        `Payload JSON inválido: ${JSON.stringify({
          password: 'fict"dos resto_secreto_comilla',
          usuario: "ana",
        })}`,
      ),
    );
    expect(conComillaEscapada.error.mensaje).not.toContain("fict");
    expect(conComillaEscapada.error.mensaje).not.toContain(
      "resto_secreto_comilla",
    );
    expect(conComillaEscapada.error.mensaje).toContain(
      '"password": "[REDACTED]"',
    );
    expect(conComillaEscapada.error.mensaje).toContain('"usuario":"ana"');

    const conBarraFinal = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        `Payload JSON inválido: ${JSON.stringify({
          password: "fict_barra\\",
          usuario: "ana",
        })}`,
      ),
    );
    expect(conBarraFinal.error.mensaje).not.toContain("fict_barra");
    expect(conBarraFinal.error.mensaje).toContain('"password": "[REDACTED]"');
    expect(conBarraFinal.error.mensaje).toContain('"usuario":"ana"');

    const comillasSimples = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        `Obj: {'password': 'fict"tres resto_doble_en_simple', 'clave': 'fict\\'cuatro resto_apostrofe_escapado', 'usuario': 'ana'}`,
      ),
    );
    for (const secreto of [
      "fict",
      "resto_doble_en_simple",
      "resto_apostrofe_escapado",
    ]) {
      expect(comillasSimples.error.mensaje).not.toContain(secreto);
    }
    expect(comillasSimples.error.mensaje).toContain("'usuario': 'ana'");

    const truncadoSinCierre = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(`Payload truncado: {"password":"fict'cinco resto_sin_cierre`),
    );
    expect(truncadoSinCierre.error.mensaje).not.toContain("fict");
    expect(truncadoSinCierre.error.mensaje).not.toContain("resto_sin_cierre");
    expect(truncadoSinCierre.error.mensaje).toContain(
      '"password": "[REDACTED]"',
    );
  });

  test("redacta pares clave-valor con comillas internas o escapadas y espacios sin afectar campos vecinos", () => {
    const entradaKv = [
      `password="fict'kv1 resto_kv_apostrofe"`,
      `clave: "fict\\"kv2 resto_kv_comilla"`,
      `SEED_ADMIN_PASSWORD='fict"kv3 resto_kv_simple_doble'`,
      `POSTGRES_PASSWORD='fict\\'kv4 resto_kv_simple_esc'`,
      `usuario=ana`,
    ].join(" ");

    const registro = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(entradaKv),
    );
    for (const secreto of [
      "fict",
      "resto_kv_apostrofe",
      "resto_kv_comilla",
      "resto_kv_simple_doble",
      "resto_kv_simple_esc",
    ]) {
      expect(registro.error.mensaje).not.toContain(secreto);
    }
    expect(registro.error.mensaje).toContain("password=[REDACTED]");
    expect(registro.error.mensaje).toContain("clave:[REDACTED]");
    expect(registro.error.mensaje).toContain("SEED_ADMIN_PASSWORD=[REDACTED]");
    expect(registro.error.mensaje).toContain("POSTGRES_PASSWORD=[REDACTED]");
    expect(registro.error.mensaje).toContain("usuario=ana");
  });

  test("redacta secretos en JSON doblemente escapado con JSON.stringify anidado y conserva campos útiles en el registro completo", () => {
    const registros: RegistroErrorHttp500[] = [];
    const set: { status?: number | string } = {};
    const request = new Request("http://localhost/api/auth/login", {
      method: "POST",
    });

    const anidado = JSON.stringify({
      payload: JSON.stringify({
        password: "fict'uno resto_doble_apostrofe",
        clave: 'fict"dos resto_doble_comilla',
        usuario: "ana",
      }),
    });

    const error = Object.assign(new Error(`Error en payload: ${anidado}`), {
      code: "08006",
      cause: Object.assign(new Error("fallo interno"), { code: "57P01" }),
    });

    const respuesta = formatearErrorHttp("UNKNOWN", error, set, {
      request,
      registrar: (entrada) => registros.push(entrada),
    });

    expect(set.status).toBe(500);
    expect(respuesta).toEqual({ error: "Error interno del servidor" });
    expect(registros).toHaveLength(1);

    const entrada = registros[0]!;
    const serializado = JSON.stringify(entrada);
    for (const secreto of [
      "fict",
      "resto_doble_apostrofe",
      "resto_doble_comilla",
    ]) {
      expect(serializado).not.toContain(secreto);
    }
    expect(entrada.nivel).toBe("error");
    expect(entrada.evento).toBe("http_500");
    expect(entrada.metodo).toBe("POST");
    expect(entrada.ruta).toBe("/api/auth/login");
    expect(entrada.codigoElysia).toBe("UNKNOWN");
    expect(entrada.error.nombre).toBe("Error");
    expect(entrada.error.codigoPg).toBe("08006");
    expect(entrada.error.causaNombre).toBe("Error");
    expect(entrada.error.causaCodigoPg).toBe("57P01");
    expect(entrada.error.mensaje).toContain('\\"password\\": \\"[REDACTED]\\"');
    expect(entrada.error.mensaje).toContain('\\"clave\\": \\"[REDACTED]\\"');
    expect(entrada.error.mensaje).toContain('\\"usuario\\":\\"ana\\"');

    const conBarrasYComillas = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        JSON.stringify({
          payload: JSON.stringify({
            password: "fict\\tres resto_doble_barra",
            token: "fict_barra_final\\",
            secreto: 'fict\\"cuatro resto_barra_comilla',
            usuario: "luis",
          }),
        }),
      ),
    );
    const serializadoBarras = JSON.stringify(conBarrasYComillas);
    for (const secreto of [
      "fict",
      "resto_doble_barra",
      "fict_barra_final",
      "resto_barra_comilla",
    ]) {
      expect(serializadoBarras).not.toContain(secreto);
    }
    expect(conBarrasYComillas.error.mensaje).toContain(
      '\\"usuario\\":\\"luis\\"',
    );

    const conEspaciosYNumerico = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        JSON.stringify({
          payload: JSON.stringify(
            {
              admin_password: "fict admin espacio",
              pin: 9876,
              usuario: "eva",
            },
            null,
            2,
          ),
        }),
      ),
    );
    const serializadoEspacios = JSON.stringify(conEspaciosYNumerico);
    for (const secreto of ["fict", "admin espacio", "9876"]) {
      expect(serializadoEspacios).not.toContain(secreto);
    }
    expect(conEspaciosYNumerico.error.mensaje).toContain(
      '\\"admin_password\\": \\"[REDACTED]\\"',
    );
    expect(conEspaciosYNumerico.error.mensaje).toContain(
      '\\"pin\\": \\"[REDACTED]\\"',
    );
    expect(conEspaciosYNumerico.error.mensaje).toContain(
      '\\"usuario\\": \\"eva\\"',
    );
  });

  test("redacta JSON doblemente escapado truncado y entradas largas sin filtrar secretos", () => {
    const truncadoEof = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        '{"payload":"{\\"password\\":\\"fict\\\\\\"parcial resto_sin_cierre',
      ),
    );
    expect(JSON.stringify(truncadoEof)).not.toContain("fict");
    expect(JSON.stringify(truncadoEof)).not.toContain("resto_sin_cierre");
    expect(truncadoEof.error.mensaje).toContain(
      '\\"password\\": \\"[REDACTED]\\"',
    );

    for (const barrasFinales of ["\\", "\\\\", "\\\\\\"]) {
      const truncadoBarras = construirRegistroErrorHttp500(
        "UNKNOWN",
        new Error(
          `{"payload":"{\\"token\\":\\"fict_trunc_barras${barrasFinales}`,
        ),
      );
      expect(JSON.stringify(truncadoBarras)).not.toContain("fict_trunc_barras");
      expect(truncadoBarras.error.mensaje).toContain(
        '\\"token\\": \\"[REDACTED]\\"',
      );
    }

    const truncadoDentroExterno = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        JSON.stringify({
          payload: '{"password":"fict_trunc_interno',
          usuario: "ana",
        }),
      ),
    );
    expect(JSON.stringify(truncadoDentroExterno)).not.toContain(
      "fict_trunc_interno",
    );
    expect(truncadoDentroExterno.error.mensaje).toContain('"usuario":"ana"');

    const truncadoConBarraAntesDeCierreExterno = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        JSON.stringify({
          payload: '{"password":"fict_trunc_barra\\',
          usuario: "ana",
        }),
      ),
    );
    expect(JSON.stringify(truncadoConBarraAntesDeCierreExterno)).not.toContain(
      "fict_trunc_barra",
    );
    expect(truncadoConBarraAntesDeCierreExterno.error.mensaje).toContain(
      '"usuario":"ana"',
    );

    const entradaLarga = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        JSON.stringify({
          detalle: "d".repeat(270),
          payload: JSON.stringify({
            password: `fict_largo_${"s".repeat(120)}_cola_secreta`,
            usuario: "ana",
          }),
        }),
      ),
    );
    expect(entradaLarga.error.mensaje.length).toBeLessThanOrEqual(301);
    expect(entradaLarga.error.mensaje.endsWith("…")).toBe(true);
    expect(JSON.stringify(entradaLarga)).not.toContain("fict_largo");
    expect(JSON.stringify(entradaLarga)).not.toContain("cola_secreta");
  });

  test("redacta JSON doblemente escapado con espacios válidos serializados (LF, TAB, CR, CRLF y combinaciones) a ambos lados de dos puntos", () => {
    const registros: RegistroErrorHttp500[] = [];
    const set: { status?: number | string } = {};
    const request = new Request("http://localhost/api/auth/login", {
      method: "POST",
    });

    const payloadConSaltosYTabs = JSON.stringify({
      payload:
        '{"password":\n"fict_lf_valor","clave":\t"fict_tab_valor","usuario":"ana"}',
    });

    const error = Object.assign(
      new Error(`Payload: ${payloadConSaltosYTabs}`),
      { code: "08006" },
    );

    const respuesta = formatearErrorHttp("UNKNOWN", error, set, {
      request,
      registrar: (entrada) => registros.push(entrada),
    });

    expect(set.status).toBe(500);
    expect(respuesta).toEqual({ error: "Error interno del servidor" });
    expect(registros).toHaveLength(1);

    const entrada = registros[0]!;
    const serializado = JSON.stringify(entrada);
    for (const secreto of ["fict_lf_valor", "fict_tab_valor"]) {
      expect(serializado).not.toContain(secreto);
    }
    expect(entrada.nivel).toBe("error");
    expect(entrada.evento).toBe("http_500");
    expect(entrada.metodo).toBe("POST");
    expect(entrada.ruta).toBe("/api/auth/login");
    expect(entrada.codigoElysia).toBe("UNKNOWN");
    expect(entrada.error.codigoPg).toBe("08006");
    expect(entrada.error.mensaje).toContain('\\"password\\": \\"[REDACTED]\\"');
    expect(entrada.error.mensaje).toContain('\\"clave\\": \\"[REDACTED]\\"');
    expect(entrada.error.mensaje).toContain('\\"usuario\\":\\"ana\\"');

    const registroCrlfYCombinaciones = construirRegistroErrorHttp500(
      "UNKNOWN",
      new Error(
        JSON.stringify({
          payload:
            '{"token" \r\n\t :\r\n\t "fict_crlf_ambos","secreto"\r:\n\t "fict_cr_lf","pin"\n\t:\r\n9876,"usuario":"luis"}',
        }),
      ),
    );
    const serializadoCrlf = JSON.stringify(registroCrlfYCombinaciones);
    for (const secreto of ["fict_crlf_ambos", "fict_cr_lf", "9876"]) {
      expect(serializadoCrlf).not.toContain(secreto);
    }
    expect(registroCrlfYCombinaciones.error.mensaje).toContain(
      '\\"token\\": \\"[REDACTED]\\"',
    );
    expect(registroCrlfYCombinaciones.error.mensaje).toContain(
      '\\"secreto\\": \\"[REDACTED]\\"',
    );
    expect(registroCrlfYCombinaciones.error.mensaje).toContain(
      '\\"pin\\": \\"[REDACTED]\\"',
    );
    expect(registroCrlfYCombinaciones.error.mensaje).toContain(
      '\\"usuario\\":\\"luis\\"',
    );
  });

  test("sanitiza entradas extensas y con escapes repetidos sin degradación cuadrática", () => {
    const entradasPatologicas = [
      `{"password":"${"a".repeat(20_000)}`,
      `{"password":"${'\\"'.repeat(10_000)}`,
      `{"password":"${"\\".repeat(20_001)}`,
      `${"a_".repeat(10_000)}token=fict_largo`,
      `${"a_".repeat(10_000)}sin_coincidencia`,
      `{"payload":"{\\"password\\":\\"${"a".repeat(20_000)}`,
      `{"payload":"{\\"password\\":\\"${'\\\\\\"'.repeat(10_000)}`,
      `{"payload":"{\\"password\\":\\"${"\\".repeat(20_001)}`,
      `{"payload":"{\\"${"a_".repeat(10_000)}token\\":\\"fict_doble_largo\\"}`,
      `{"payload":"{\\"password\\"${"\\r\\n\\t ".repeat(5_000)}:${"\\n\\t ".repeat(5_000)}\\"fict_espacios_largos\\""}`,
      `{"payload":"{\\"password\\"${"\\n".repeat(20_000)}sin_dos_puntos"}`,
      `{"payload":"{\\"password\\":${"\\r\\n".repeat(10_000)}`,
    ];

    const inicio = performance.now();
    for (const entrada of entradasPatologicas) {
      const resultado = sanitizarTextoLog(entrada);
      expect(resultado).not.toContain("fict_largo");
      expect(resultado).not.toContain("fict_doble_largo");
      expect(resultado).not.toContain("fict_espacios_largos");
    }
    const duracionMs = performance.now() - inicio;
    expect(duracionMs).toBeLessThan(200);
  });
});
