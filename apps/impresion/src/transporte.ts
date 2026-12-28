import { createConnection } from "node:net";
import {
  validarDestinoImpresion,
  type PoliticaDestinoImpresion,
  type ResultadoReporteComanda,
} from "@mesa-pos/contracts";

export type ResultadoEnvio = {
  resultado: ResultadoReporteComanda;
  error?: string;
};

export type ResultadoPruebaConexion = {
  ok: boolean;
  mensaje: string;
};

export type DestinoImpresion = {
  descripcion: string;
  enviar(bytes: Uint8Array): Promise<ResultadoEnvio>;
  probarConexion?: () => Promise<ResultadoPruebaConexion>;
};

// Protocolo ESC/POS sobre TCP 9100: DLE EOT 2 y DLE EOT 4 consultan estado antes de enviar;
// GS r 1 confirma procesamiento después del corte.
export function crearDestinoTcp(opciones: {
  host: string;
  port: number;
  timeoutMs?: number;
  politicaDestino?: PoliticaDestinoImpresion;
}): DestinoImpresion {
  const timeoutMs = opciones.timeoutMs ?? 8000;

  function validarAntesDeConectar(): string | null {
    if (!opciones.politicaDestino) return null;
    const res = validarDestinoImpresion(
      opciones.host,
      opciones.port,
      opciones.politicaDestino,
    );
    return res.ok ? null : res.error;
  }

  function ejecutarHandshakeEscPos(
    bytes: Uint8Array | null,
    timeoutOperacionMs: number,
  ): Promise<ResultadoEnvio> {
    const errorPolitica = validarAntesDeConectar();
    if (errorPolitica) {
      return Promise.resolve({ resultado: "fallo", error: errorPolitica });
    }

    return new Promise((resolve) => {
      const socket = createConnection({
        host: opciones.host,
        port: opciones.port,
      });
      let fase: "conectar" | "equipo" | "papel" | "enviado" = "conectar";
      let terminado = false;

      const timer = setTimeout(
        () => finalizar("La impresora no respondió a tiempo"),
        timeoutOperacionMs,
      );

      function finalizar(error: string | null) {
        if (terminado) return;
        terminado = true;
        clearTimeout(timer);
        socket.destroy();
        if (!error) {
          resolve({ resultado: "impresa" });
        } else if (fase === "enviado") {
          resolve({ resultado: "incierta", error });
        } else {
          resolve({ resultado: "fallo", error });
        }
      }

      socket.once("error", () => finalizar("Sin conexión con la impresora"));
      socket.once("close", () =>
        finalizar("Se cerró la conexión sin respuesta"),
      );
      socket.once("connect", () => {
        fase = "equipo";
        socket.write(Buffer.from([16, 4, 2]));
      });
      socket.on("data", (data) => {
        if (terminado) return;
        if (typeof data === "string" || data.length !== 1) {
          return finalizar("Respuesta de estado inesperada");
        }
        const flag = data[0]!;
        if (fase === "enviado") {
          if ((flag & 0xfc) !== 0) {
            return finalizar("Revisar salida y papel en cocina");
          }
          return finalizar(null);
        }
        if ((flag & 0x93) !== 0x12) {
          return finalizar("Estado ESC/POS inválido");
        }
        if (fase === "equipo") {
          if (flag & 32) return finalizar("Impresora sin papel");
          if (flag & 4) return finalizar("Tapa abierta");
          if (flag & 64) return finalizar("Impresora fuera de línea");
          fase = "papel";
          socket.write(Buffer.from([16, 4, 4]));
        } else if (fase === "papel") {
          if (flag & 96) return finalizar("Impresora sin papel");
          if (bytes === null) {
            return finalizar(null);
          }
          fase = "enviado";
          socket.write(
            Buffer.concat([Buffer.from(bytes), Buffer.from([29, 114, 1])]),
          );
        }
      });
    });
  }

  return {
    descripcion: `TCP ${opciones.host}:${opciones.port}`,
    enviar(bytes: Uint8Array): Promise<ResultadoEnvio> {
      return ejecutarHandshakeEscPos(bytes, timeoutMs);
    },
    async probarConexion(): Promise<ResultadoPruebaConexion> {
      const res = await ejecutarHandshakeEscPos(
        null,
        Math.min(timeoutMs, 5000),
      );
      if (res.resultado === "impresa") {
        return {
          ok: true,
          mensaje: "Conexión verificada: impresora lista",
        };
      }
      return {
        ok: false,
        mensaje: res.error || "No se pudo verificar la impresora",
      };
    },
  };
}
