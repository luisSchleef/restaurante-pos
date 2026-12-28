import { describe, expect, test } from "bun:test";
import {
  esNombreBasePruebas,
  MAX_BYTES_NOMBRE_DB,
  validarBaseDatosReal,
  validarEntornoDbPruebas,
} from "@mesa-pos/database/test-db";
import { crearControlDbPruebas } from "./db";

describe("Protección de base de datos de pruebas", () => {
  test("exige TEST_DATABASE_URL explícita y nunca hace fallback a DATABASE_URL", () => {
    for (const env of [
      {},
      { TEST_DATABASE_URL: "   " },
      { DATABASE_URL: "postgresql://user:pass@127.0.0.1:5433/mesa_pos_test" },
    ]) {
      expect(() => validarEntornoDbPruebas(env)).toThrow("TEST_DATABASE_URL");
    }
  });

  test("rechaza URLs inválidas, protocolos no PostgreSQL y parámetros de redefinición ambiguos", () => {
    for (const url of [
      "no-es-una-url",
      "http://127.0.0.1:5433/mesa_pos_test",
      "mysql://u:p@127.0.0.1:3306/mesa_pos_test",
      "postgresql:///mesa_pos_test",
      "postgresql://u:p@/mesa_pos_test",
      "postgresql://u:p@127.0.0.1:5433",
      "postgresql://u:p@127.0.0.1:5433/",
      "postgresql://u:p@127.0.0.1:5433/otra/mesa_pos_test",
      "postgresql://u:p@127.0.0.1:0/mesa_pos_test",
      "postgresql://u:p@127.0.0.1:99999/mesa_pos_test",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?dbname=mesa_pos",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?DATABASE=mesa_pos",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?db=mesa_pos",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?host=db-prod",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?hostaddr=10.0.0.5",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?port=5432",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?service=prod",
      "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?servicefile=/tmp/pg_service.conf",
    ]) {
      expect(() =>
        validarEntornoDbPruebas({ TEST_DATABASE_URL: url }),
      ).toThrow();
    }

    // Parámetros de conexión inocuos siguen permitidos
    const ok = validarEntornoDbPruebas({
      TEST_DATABASE_URL:
        "postgresql://u:p@127.0.0.1:5433/mesa_pos_test?sslmode=disable&application_name=ci",
    });
    expect(ok.baseDatos).toBe("mesa_pos_test");
  });

  test("exige nombre simple en minúsculas ASCII, máximo 63 bytes y sufijo _test", () => {
    const limiteExacto = `${"a".repeat(MAX_BYTES_NOMBRE_DB - 5)}_test`;
    const excedeLimite = `${"a".repeat(MAX_BYTES_NOMBRE_DB - 4)}_test`;

    for (const valido of [
      "mesa_pos_test",
      "app_api_test",
      "mesa-pos_test",
      limiteExacto,
    ]) {
      expect(esNombreBasePruebas(valido)).toBe(true);
      expect(
        validarEntornoDbPruebas({
          TEST_DATABASE_URL: `postgresql://u:p@127.0.0.1:5433/${valido}`,
        }).baseDatos,
      ).toBe(valido);
    }

    for (const invalido of [
      "",
      "_test",
      "mesa_pos",
      "test_mesa_pos",
      "mesa_pos-test",
      "mesa_pos_TEST",
      "Mesa_pos_test",
      "mesa_pos_test_2",
      "-mesa_pos_test",
      "_mesa_pos_test",
      "mesa_pos%5Ftest",
      "mesa_pos;drop_test",
      "café_test",
      excedeLimite,
    ]) {
      expect(esNombreBasePruebas(invalido)).toBe(false);
      expect(() =>
        validarEntornoDbPruebas({
          TEST_DATABASE_URL: `postgresql://u:p@127.0.0.1:5433/${invalido}`,
        }),
      ).toThrow();
    }
  });

  test("rechaza mismo nombre que DATABASE_URL o POSTGRES_DB independientemente de host, puerto o credenciales", () => {
    const casosBloqueados: Array<Record<string, string>> = [
      // Mismo nombre con credenciales distintas
      {
        DATABASE_URL:
          "postgresql://admin_prod:sec1@127.0.0.1:5433/mesa_pos_test",
        TEST_DATABASE_URL:
          "postgresql://runner:sec2@127.0.0.1:5433/mesa_pos_test",
      },
      // Host, puerto, protocolo y credenciales completamente distintos, pero mismo nombre
      {
        DATABASE_URL:
          "postgres://prod:clave@db-prod.interna:5432/mesa_pos_test",
        TEST_DATABASE_URL:
          "postgresql://test:otra@127.0.0.1:55432/mesa_pos_test",
      },
      // DATABASE_URL con mayúsculas, percent-encoding o query dbname
      {
        DATABASE_URL: "postgresql://u1:p1@db.remota:5432/Mesa_pos_test",
        TEST_DATABASE_URL: "postgresql://u2:p2@localhost:5433/mesa_pos_test",
      },
      {
        DATABASE_URL: "postgresql://u1:p1@db.remota:5432/mesa_pos%5Ftest",
        TEST_DATABASE_URL: "postgresql://u2:p2@localhost:5433/mesa_pos_test",
      },
      {
        DATABASE_URL:
          "postgresql://u1:p1@db.remota:5432/otra?dbname=mesa_pos_test",
        TEST_DATABASE_URL: "postgresql://u2:p2@localhost:5433/mesa_pos_test",
      },
      // POSTGRES_DB sola o acompañada de DATABASE_URL con otro nombre, en distinto host/puerto
      {
        POSTGRES_DB: "mesa_pos_test",
        TEST_DATABASE_URL: "postgresql://u:p@otro-host:55432/mesa_pos_test",
      },
      {
        DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos",
        POSTGRES_DB: "mesa_pos_test",
        TEST_DATABASE_URL: "postgresql://u:p@otro-host:55432/mesa_pos_test",
      },
    ];

    for (const env of casosBloqueados) {
      expect(() => validarEntornoDbPruebas(env)).toThrow(
        "coincide con la base principal",
      );
    }

    // Falla cerrado si DATABASE_URL está definida pero es inválida
    expect(() =>
      validarEntornoDbPruebas({
        DATABASE_URL: "no-valido",
        TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos_test",
      }),
    ).toThrow("DATABASE_URL");
  });

  test("acepta base dedicada distinta y nunca expone credenciales en errores", () => {
    const validacion = validarEntornoDbPruebas({
      DATABASE_URL: "postgresql://mesa_pos:clave_dev@127.0.0.1:5433/mesa_pos",
      POSTGRES_DB: "mesa_pos",
      TEST_DATABASE_URL:
        "postgresql://mesa_pos:clave_dev@127.0.0.1:5433/mesa_pos_test",
    });
    expect(validacion.baseDatos).toBe("mesa_pos_test");

    let mensajeError = "";
    try {
      validarEntornoDbPruebas({
        DATABASE_URL:
          "postgresql://usuario_secreto:pass_super_123@db-prod:5432/mesa_pos_test",
        TEST_DATABASE_URL:
          "postgresql://otro_user:otra_pass_456@127.0.0.1:55432/mesa_pos_test",
      });
    } catch (err) {
      mensajeError = err instanceof Error ? err.message : String(err);
    }
    expect(mensajeError).toContain("mesa_pos_test");
    expect(mensajeError).not.toContain("usuario_secreto");
    expect(mensajeError).not.toContain("pass_super_123");
    expect(mensajeError).not.toContain("otro_user");
    expect(mensajeError).not.toContain("otra_pass_456");
  });

  test("valida current_database() y bloquea migración/limpieza ante discrepancia o mutación", async () => {
    const validacion = validarEntornoDbPruebas({
      DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos",
      TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos_test",
    });

    expect(validarBaseDatosReal("mesa_pos_test", validacion)).toBe(
      "mesa_pos_test",
    );
    expect(() => validarBaseDatosReal("mesa_pos", validacion)).toThrow(
      "sufijo",
    );
    expect(() => validarBaseDatosReal("otra_base_test", validacion)).toThrow(
      "no coincide con TEST_DATABASE_URL",
    );
    expect(() => validarBaseDatosReal("", validacion)).toThrow(
      "current_database()",
    );
    expect(() => validarBaseDatosReal(null, validacion)).toThrow(
      "current_database()",
    );

    // 1. Guardia estática impide abrir conexión
    let conexiones = 0;
    expect(() =>
      crearControlDbPruebas(
        () => {
          conexiones++;
          return {
            consultarBaseActual: async () => "mesa_pos_test",
            migrar: async () => {},
            limpiar: async () => {},
            cerrar: async () => {},
          };
        },
        {
          DATABASE_URL: "postgresql://u1:p1@db-prod:5432/mesa_pos_test",
          TEST_DATABASE_URL: "postgresql://u2:p2@127.0.0.1:5433/mesa_pos_test",
        },
      ),
    ).toThrow("coincide con la base principal");
    expect(conexiones).toBe(0);

    // 2. Guardia runtime bloquea migrar y limpiar si current_database() no coincide
    let migraciones = 0;
    let limpiezas = 0;
    const bloqueado = crearControlDbPruebas(
      () => ({
        consultarBaseActual: async () => "mesa_pos",
        migrar: async () => {
          migraciones++;
        },
        limpiar: async () => {
          limpiezas++;
        },
        cerrar: async () => {},
      }),
      {
        DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos",
        TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos_test",
      },
    );

    await expect(bloqueado.preparar()).rejects.toThrow(
      "operación destructiva cancelada",
    );
    await expect(bloqueado.limpiar()).rejects.toThrow(
      "operación destructiva cancelada",
    );
    expect(migraciones).toBe(0);
    expect(limpiezas).toBe(0);
    await bloqueado.cerrar();

    // 3. Flujo válido verifica current_database() antes de migrar y limpiar, detecta mutación y cierra una sola vez
    const envMutable: Record<string, string | undefined> = {
      DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos",
      TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5433/mesa_pos_test",
    };
    const eventos: string[] = [];
    let cierres = 0;
    const ok = crearControlDbPruebas(
      () => ({
        consultarBaseActual: async () => {
          eventos.push("check");
          return "mesa_pos_test";
        },
        migrar: async () => {
          eventos.push("migrar");
        },
        limpiar: async () => {
          eventos.push("limpiar");
        },
        cerrar: async () => {
          cierres++;
        },
      }),
      envMutable,
    );

    await ok.preparar();
    await ok.limpiar();
    expect(eventos).toEqual(["check", "migrar", "check", "limpiar"]);

    envMutable.TEST_DATABASE_URL = "postgresql://u:p@127.0.0.1:5433/otra_test";
    await expect(ok.limpiar()).rejects.toThrow("cambió tras abrir la conexión");

    await ok.cerrar();
    await ok.cerrar();
    expect(cierres).toBe(1);
  });
});
