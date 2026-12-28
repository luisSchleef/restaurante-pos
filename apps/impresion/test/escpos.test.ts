import { describe, expect, test } from "bun:test";
import { type AddressInfo, createServer, type Socket } from "node:net";
import {
  leerConfigServicio,
  resolverPoliticaDestinoConector,
} from "../src/config";
import { formatearComanda, formatearTicketPrueba } from "../src/escpos";
import { crearDestinoTcp } from "../src/transporte";
import { ejecutarServicioImpresion, procesarSiguiente } from "../src/worker";

const DLE_EOT_2 = Buffer.from([16, 4, 2]);
const DLE_EOT_4 = Buffer.from([16, 4, 4]);
const GS_R_1 = Buffer.from([29, 114, 1]);

async function conImpresoraTcpLoopback<T>(
  manejarConexion: (socket: Socket) => void,
  ejecutar: (port: number) => Promise<T>,
): Promise<T> {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    manejarConexion(socket);
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const { port } = server.address() as AddressInfo;
  try {
    return await ejecutar(port);
  } finally {
    for (const socket of sockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function obtenerPuertoCerrado(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

describe("Formato ESC/POS, configuración y transporte TCP", () => {
  test("conserva acentos en Windows-1252, bloquea inyección ESC/POS y marca copias", () => {
    const original = formatearComanda({
      id: "cmd-1",
      pedidoId: "ped-1",
      numeroPedido: 1,
      mesaNumero: 4,
      mesaNombre: "Terraza 1",
      mesero: "Ana Ñáñez",
      nombreRestaurante: "El Buen Sabor",
      enviadoEn: "2026-12-22T15:30:00.000Z",
      esCopia: false,
      lineas: [
        {
          nombre: "Pollo con papas",
          cantidad: 2,
          nota: "1 sin cebolla \x1bp\x00\n\x1dV\x00",
        },
        { nombre: "Té helado", cantidad: 1, nota: "ÁÉÍÓÚ áéíóú Ññ" },
      ],
    });

    const texto = original.toString("latin1");
    expect(texto).toContain("\x1bt\x10");
    expect(texto).toContain("EL BUEN SABOR");
    expect(texto).toContain("MESA 04");
    expect(texto).toContain("Terraza 1");
    expect(texto).toContain("Pedido #1");
    expect(texto).toContain("2 x Pollo con papas");
    expect(texto).toContain("* 1 sin cebolla");
    expect(texto).toContain("ÁÉÍÓÚ áéíóú Ññ");
    expect(texto).not.toContain("COPIA");
    expect(texto).not.toContain("\x1bp");
    // Un único comando de corte al final del ticket
    expect(texto.split("\x1dV")).toHaveLength(2);

    const copia = formatearComanda(
      {
        id: "cmd-1",
        pedidoId: "ped-1",
        numeroPedido: 1,
        mesaNumero: 4,
        mesero: "Ana",
        enviadoEn: "2026-12-22T15:30:00.000Z",
        esCopia: true,
        lineas: [{ nombre: "Bebida 350 ml", cantidad: 1, nota: null }],
      },
      { papel: 58 },
    ).toString("latin1");
    expect(copia).toContain("RESTAURANTE");
    expect(copia).toContain("*** COPIA ***");
  });

  test("formatea comandas de anulación parcial y total sin encabezado COCINA", () => {
    const parcial = formatearComanda({
      id: "cmd-anu-1",
      pedidoId: "ped-1",
      numeroPedido: 1,
      mesaNumero: 4,
      mesero: "Ana",
      enviadoEn: "2026-12-22T15:35:00.000Z",
      anulacion: "parcial",
      esCopia: false,
      lineas: [{ nombre: "Hamburguesa", cantidad: 1, nota: "sin cebolla" }],
    }).toString("latin1");
    expect(parcial).toContain("ANULACIÓN");
    expect(parcial).toContain("PARCIAL");
    expect(parcial).toContain("NO PREPARAR ESTAS UNIDADES");
    expect(parcial).not.toContain("COCINA");
    expect(parcial).toContain("1 x Hamburguesa");
    expect(parcial).toContain("* sin cebolla");

    const total = formatearComanda({
      id: "cmd-anu-2",
      pedidoId: "ped-1",
      numeroPedido: 1,
      mesaNumero: 4,
      mesero: "Ana",
      enviadoEn: "2026-12-22T15:36:00.000Z",
      anulacion: "total",
      esCopia: false,
      lineas: [{ nombre: "Bebida 350 ml", cantidad: 1, nota: null }],
    }).toString("latin1");
    expect(total).toContain("ANULACIÓN");
    expect(total).toContain("PEDIDO COMPLETO");
    expect(total).toContain("NO PREPARAR ESTAS UNIDADES");
    expect(total).not.toContain("COCINA");
    expect(total).toContain("1 x Bebida 350 ml");
  });

  test("valida variables de configuración del servicio y política de red", () => {
    expect(resolverPoliticaDestinoConector({})).toBe("lan");
    expect(
      resolverPoliticaDestinoConector({ IMPRESORA_SOLO_LOOPBACK: "true" }),
    ).toBe("solo_loopback");
    expect(
      resolverPoliticaDestinoConector({ IMPRESORA_PERMITIR_LOOPBACK: "true" }),
    ).toBe("lan_o_loopback");

    // En producción siempre rige política LAN estricta
    expect(
      resolverPoliticaDestinoConector({
        NODE_ENV: "production",
        IMPRESORA_SOLO_LOOPBACK: "true",
      }),
    ).toBe("lan");

    expect(() => leerConfigServicio({})).toThrow(/IMPRESORA_TOKEN/);

    expect(() =>
      leerConfigServicio({
        NODE_ENV: "production",
        IMPRESORA_TOKEN: "impresion_dev_token",
      }),
    ).toThrow("desarrollo");

    const cfg = leerConfigServicio({
      API_URL: "http://127.0.0.1:3001///",
      IMPRESORA_TOKEN: "secreto-local",
      IMPRESION_INTERVALO_MS: "50",
    });
    expect(cfg).toEqual({
      apiUrl: "http://127.0.0.1:3001",
      token: "secreto-local",
      zonaHoraria: "America/Santiago",
      intervaloMs: 1500,
      politicaDestino: "lan",
    });
  });

  test("formatea ticket de prueba en 80 mm y 58 mm y valida probarConexion y política en transporte TCP", async () => {
    const ticketPrueba = formatearTicketPrueba({
      nombreRestaurante: "El Buen Sabor",
      nombreImpresora: "Cocina Principal",
      host: "192.168.1.50",
      puerto: 9100,
      papel: 58,
      fechaIso: "2026-12-22T15:30:00.000Z",
    }).toString("latin1");

    expect(ticketPrueba).toContain("EL BUEN SABOR");
    expect(ticketPrueba).toContain("TICKET DE PRUEBA");
    expect(ticketPrueba).toContain("Cocina Principal");
    expect(ticketPrueba).toContain("192.168.1.50:9100");
    expect(ticketPrueba).toContain("58 mm");
    expect(ticketPrueba.split("\x1dV")).toHaveLength(2);

    // Política LAN bloquea 127.0.0.1 antes de abrir socket
    const bloqueado = await crearDestinoTcp({
      host: "127.0.0.1",
      port: 9100,
      politicaDestino: "lan",
    }).probarConexion!();
    expect(bloqueado.ok).toBe(false);
    expect(bloqueado.mensaje).toContain("red local");

    // probarConexion verifica DLE EOT 2 y DLE EOT 4 sin enviar bytes de impresión ni corte
    const recibidos: Buffer[] = [];
    const ok = await conImpresoraTcpLoopback(
      (socket) => {
        let paso = 0;
        socket.on("data", (chunk) => {
          recibidos.push(Buffer.from(chunk));
          if (paso < 2) {
            paso++;
            socket.write(Buffer.from([0x12]));
          }
        });
      },
      (port) =>
        crearDestinoTcp({
          host: "127.0.0.1",
          port,
          politicaDestino: "solo_loopback",
        }).probarConexion!(),
    );
    expect(ok).toEqual({
      ok: true,
      mensaje: "Conexión verificada: impresora lista",
    });
    expect(recibidos).toEqual([DLE_EOT_2, DLE_EOT_4]);
  });

  test("ejecutarServicioImpresion en modo dinámico aplica cambios en caliente y ejecuta pruebas sin reiniciar", async () => {
    const controller = new AbortController();
    const reportesPrueba: Array<{ id: string; ok: boolean; mensaje: string }> =
      [];
    const destinosUsados: string[] = [];
    let cicloSync = 0;

    const fetchFn = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url.endsWith("/api/impresion/sincronizar")) {
        cicloSync++;
        if (cicloSync === 1) {
          // Prueba con destino no autorizado por política solo_loopback -> rechazada sin conectar
          return new Response(
            JSON.stringify({
              configuracion: null,
              prueba: {
                id: "prueba-bloqueada",
                tipo: "conexion",
                host: "192.168.1.50",
                puerto: 9100,
                papel: 80,
                nombreImpresora: "Cocina",
                nombreRestaurante: "Restaurante",
                creadoEn: "2026-12-22T18:00:00.000Z",
              },
            }),
            { status: 200 },
          );
        }
        if (cicloSync === 2) {
          // Prueba de ticket válida en loopback
          return new Response(
            JSON.stringify({
              configuracion: {
                nombre: "Cocina",
                host: "127.0.0.1",
                puerto: 9100,
                papel: 58,
                activa: true,
                actualizadoEn: "2026-12-22T18:00:00.000Z",
              },
              prueba: {
                id: "prueba-ticket",
                tipo: "ticket",
                host: "127.0.0.1",
                puerto: 9100,
                papel: 58,
                nombreImpresora: "Cocina",
                nombreRestaurante: "Restaurante",
                creadoEn: "2026-12-22T18:00:00.000Z",
              },
            }),
            { status: 200 },
          );
        }
        // Ciclo 3: sin prueba, configuración activa en caliente en puerto 9101
        queueMicrotask(() => setTimeout(() => controller.abort(), 20));
        return new Response(
          JSON.stringify({
            configuracion: {
              nombre: "Cocina",
              host: "127.0.0.1",
              puerto: 9101,
              papel: 58,
              activa: true,
              actualizadoEn: "2026-12-22T18:01:00.000Z",
            },
            prueba: null,
          }),
          { status: 200 },
        );
      }

      if (url.includes("/api/impresion/pruebas/")) {
        const id = url.split("/api/impresion/pruebas/")[1]!.split("/")[0]!;
        const body = JSON.parse(String(init?.body)) as {
          ok: boolean;
          mensaje: string;
        };
        reportesPrueba.push({ id, ...body });
        return new Response(
          JSON.stringify({
            prueba: {
              id,
              tipo: id === "prueba-ticket" ? "ticket" : "conexion",
              estado: body.ok ? "completada" : "fallida",
              ok: body.ok,
              host: "127.0.0.1",
              puerto: 9100,
              papel: 58,
              mensaje: body.mensaje,
              creadoEn: "2026-12-22T18:00:00.000Z",
              resueltoEn: "2026-12-22T18:00:01.000Z",
            },
          }),
          { status: 200 },
        );
      }

      if (url.endsWith("/api/impresion/siguiente")) {
        return new Response(JSON.stringify({ comanda: null }), { status: 200 });
      }

      return new Response(JSON.stringify({ error: "No esperado" }), {
        status: 404,
      });
    }) as typeof fetch;

    await ejecutarServicioImpresion({
      apiUrl: "http://api.local",
      token: "tok-test",
      politicaDestino: "solo_loopback",
      intervaloMs: 25,
      signal: controller.signal,
      log: () => {},
      fetchFn,
      crearDestino: ({ host, port }) => {
        destinosUsados.push(`${host}:${port}`);
        return {
          descripcion: `mock-${host}:${port}`,
          async enviar() {
            return { resultado: "impresa" };
          },
          async probarConexion() {
            return {
              ok: true,
              mensaje: "Conexión verificada: impresora lista",
            };
          },
        };
      },
    });

    expect(reportesPrueba).toHaveLength(2);
    expect(reportesPrueba[0]).toMatchObject({
      id: "prueba-bloqueada",
      ok: false,
    });
    expect(reportesPrueba[1]).toMatchObject({
      id: "prueba-ticket",
      ok: true,
    });
    expect(destinosUsados).toEqual(["127.0.0.1:9100", "127.0.0.1:9101"]);
  });

  test("transporte TCP imprime correctamente y acepta papel próximo a agotarse en GS r 1", async () => {
    const ticket = Buffer.from("\x1b@MESA 04\n\x1dV\x00", "latin1");
    const recibidoPorRespuesta = async (respuestaFinal: number) => {
      const pasos: Buffer[] = [];
      const res = await conImpresoraTcpLoopback(
        (socket) => {
          let paso = 0;
          socket.on("data", (chunk) => {
            pasos.push(Buffer.from(chunk));
            if (paso === 0) {
              paso = 1;
              socket.write(Buffer.from([0x12]));
            } else if (paso === 1) {
              paso = 2;
              socket.write(Buffer.from([0x12]));
            } else {
              socket.write(Buffer.from([respuestaFinal]));
            }
          });
        },
        (port) => crearDestinoTcp({ host: "127.0.0.1", port }).enviar(ticket),
      );
      return { res, pasos };
    };

    const ok = await recibidoPorRespuesta(0x00);
    expect(ok.res).toEqual({ resultado: "impresa" });
    expect(ok.pasos[0]).toEqual(DLE_EOT_2);
    expect(ok.pasos[1]).toEqual(DLE_EOT_4);
    expect(Buffer.concat(ok.pasos.slice(2))).toEqual(
      Buffer.concat([ticket, GS_R_1]),
    );

    const casiSinPapel = await recibidoPorRespuesta(0x03);
    expect(casiSinPapel.res).toEqual({ resultado: "impresa" });
  });

  test("transporte TCP detecta falta de papel, tapa abierta y fuera de línea antes de enviar el ticket", async () => {
    const ticket = Buffer.from("COMANDA", "latin1");

    const casos: Array<{
      nombre: string;
      respuestaEquipo: number;
      respuestaPapel?: number;
      errorEsperado: string;
    }> = [
      {
        nombre: "sin papel en DLE EOT 2",
        respuestaEquipo: 0x12 | 32,
        errorEsperado: "Impresora sin papel",
      },
      {
        nombre: "tapa abierta en DLE EOT 2",
        respuestaEquipo: 0x12 | 4,
        errorEsperado: "Tapa abierta",
      },
      {
        nombre: "fuera de línea en DLE EOT 2",
        respuestaEquipo: 0x12 | 64,
        errorEsperado: "Impresora fuera de línea",
      },
      {
        nombre: "sin papel en DLE EOT 4",
        respuestaEquipo: 0x12,
        respuestaPapel: 0x12 | 96,
        errorEsperado: "Impresora sin papel",
      },
    ];

    for (const caso of casos) {
      let bytesRecibidos: Buffer[] = [];
      const resultado = await conImpresoraTcpLoopback(
        (socket) => {
          let paso = 0;
          socket.on("data", (chunk) => {
            bytesRecibidos.push(Buffer.from(chunk));
            if (paso === 0) {
              paso = 1;
              socket.write(Buffer.from([caso.respuestaEquipo]));
            } else if (paso === 1 && caso.respuestaPapel !== undefined) {
              paso = 2;
              socket.write(Buffer.from([caso.respuestaPapel]));
            }
          });
        },
        (port) => crearDestinoTcp({ host: "127.0.0.1", port }).enviar(ticket),
      );

      expect(resultado, caso.nombre).toEqual({
        resultado: "fallo",
        error: caso.errorEsperado,
      });
      const todo = Buffer.concat(bytesRecibidos).toString("latin1");
      expect(todo, caso.nombre).not.toContain("COMANDA");
      bytesRecibidos = [];
    }
  });

  test("transporte TCP reporta fallo ante errores previos al envío (puerto cerrado, estado inválido, cierre y timeout)", async () => {
    const ticket = Buffer.from("COMANDA", "latin1");

    const puertoCerrado = await obtenerPuertoCerrado();
    const sinConexion = await crearDestinoTcp({
      host: "127.0.0.1",
      port: puertoCerrado,
      timeoutMs: 500,
    }).enviar(ticket);
    expect(sinConexion).toEqual({
      resultado: "fallo",
      error: "Sin conexión con la impresora",
    });

    const estadoInvalido = await conImpresoraTcpLoopback(
      (socket) => {
        socket.once("data", () => socket.write(Buffer.from([0x00])));
      },
      (port) => crearDestinoTcp({ host: "127.0.0.1", port }).enviar(ticket),
    );
    expect(estadoInvalido).toEqual({
      resultado: "fallo",
      error: "Estado ESC/POS inválido",
    });

    const respuestaInesperada = await conImpresoraTcpLoopback(
      (socket) => {
        socket.once("data", () => socket.write(Buffer.from([0x12, 0x12])));
      },
      (port) => crearDestinoTcp({ host: "127.0.0.1", port }).enviar(ticket),
    );
    expect(respuestaInesperada).toEqual({
      resultado: "fallo",
      error: "Respuesta de estado inesperada",
    });

    const cierrePrevio = await conImpresoraTcpLoopback(
      (socket) => {
        socket.once("data", () => socket.destroy());
      },
      (port) => crearDestinoTcp({ host: "127.0.0.1", port }).enviar(ticket),
    );
    expect(cierrePrevio).toEqual({
      resultado: "fallo",
      error: "Se cerró la conexión sin respuesta",
    });

    const timeoutPrevio = await conImpresoraTcpLoopback(
      () => {
        // Simula impresora colgada antes de responder DLE EOT 2
      },
      (port) =>
        crearDestinoTcp({ host: "127.0.0.1", port, timeoutMs: 120 }).enviar(
          ticket,
        ),
    );
    expect(timeoutPrevio).toEqual({
      resultado: "fallo",
      error: "La impresora no respondió a tiempo",
    });
  });

  test("transporte TCP marca incierta si falla tras enviar el ticket (desconexión, timeout o error en GS r 1)", async () => {
    const ticket = Buffer.from("COMANDA-ENVIADA", "latin1");

    const desconexionTrasEnvio = await conImpresoraTcpLoopback(
      (socket) => {
        let paso = 0;
        socket.on("data", () => {
          if (paso < 2) {
            paso++;
            socket.write(Buffer.from([0x12]));
          } else {
            socket.destroy();
          }
        });
      },
      (port) => crearDestinoTcp({ host: "127.0.0.1", port }).enviar(ticket),
    );
    expect(desconexionTrasEnvio).toEqual({
      resultado: "incierta",
      error: "Se cerró la conexión sin respuesta",
    });

    const timeoutTrasEnvio = await conImpresoraTcpLoopback(
      (socket) => {
        let paso = 0;
        socket.on("data", () => {
          if (paso < 2) {
            paso++;
            socket.write(Buffer.from([0x12]));
          }
          // No responde a GS r 1 para forzar timeout tras el envío
        });
      },
      (port) =>
        crearDestinoTcp({ host: "127.0.0.1", port, timeoutMs: 120 }).enviar(
          ticket,
        ),
    );
    expect(timeoutTrasEnvio).toEqual({
      resultado: "incierta",
      error: "La impresora no respondió a tiempo",
    });

    const errorSalidaTrasEnvio = await conImpresoraTcpLoopback(
      (socket) => {
        let paso = 0;
        socket.on("data", () => {
          if (paso < 2) {
            paso++;
            socket.write(Buffer.from([0x12]));
          } else {
            socket.write(Buffer.from([0x0c]));
          }
        });
      },
      (port) => crearDestinoTcp({ host: "127.0.0.1", port }).enviar(ticket),
    );
    expect(errorSalidaTrasEnvio).toEqual({
      resultado: "incierta",
      error: "Revisar salida y papel en cocina",
    });
  });

  test("worker procesarSiguiente envía una comanda real por TCP loopback y reporta impresa a la API", async () => {
    const reportes: Array<{ url: string; body: unknown }> = [];
    const chunksTicket: Buffer[] = [];

    const ciclo = await conImpresoraTcpLoopback(
      (socket) => {
        let paso = 0;
        socket.on("data", (chunk) => {
          if (paso < 2) {
            paso++;
            socket.write(Buffer.from([0x12]));
          } else {
            chunksTicket.push(Buffer.from(chunk));
            socket.write(Buffer.from([0x00]));
          }
        });
      },
      async (port) => {
        const fetchFn = (async (
          input: string | URL | Request,
          init?: RequestInit,
        ) => {
          const url = String(input);
          if (url.endsWith("/api/impresion/siguiente")) {
            return new Response(
              JSON.stringify({
                comanda: {
                  id: "cmd-loop-1",
                  pedidoId: "ped-loop-1",
                  numeroPedido: 2,
                  mesaNumero: 4,
                  mesaNombre: null,
                  mesero: "Ana",
                  nombreRestaurante: "Restaurante",
                  enviadoEn: "2026-12-22T18:00:00.000Z",
                  esCopia: false,
                  intentos: 1,
                  lineas: [
                    {
                      nombre: "Bebida 350 ml",
                      cantidad: 1,
                      nota: "sin hielo",
                    },
                  ],
                },
              }),
              { status: 200 },
            );
          }
          reportes.push({
            url,
            body: init?.body ? JSON.parse(String(init.body)) : null,
          });
          return new Response(
            JSON.stringify({
              comanda: {
                id: "cmd-loop-1",
                pedidoId: "ped-loop-1",
                estado: "impresa",
                esCopia: false,
                intentos: 1,
                ultimoError: null,
              },
            }),
            { status: 200 },
          );
        }) as typeof fetch;

        return procesarSiguiente({
          apiUrl: "http://api.local",
          token: "tok-test",
          destino: crearDestinoTcp({ host: "127.0.0.1", port }),
          fetchFn,
        });
      },
    );

    expect(ciclo).toEqual({
      procesada: true,
      comandaId: "cmd-loop-1",
      pedidoId: "ped-loop-1",
      resultado: "impresa",
      error: undefined,
    });
    expect(reportes).toEqual([
      {
        url: "http://api.local/api/impresion/cmd-loop-1/resultado",
        body: { resultado: "impresa" },
      },
    ]);
    const ticketRecibido = Buffer.concat(chunksTicket).toString("latin1");
    expect(ticketRecibido).toContain("MESA 04");
    expect(ticketRecibido).toContain("Pedido #2");
    expect(ticketRecibido).toContain("1 x Bebida 350 ml");
    expect(ticketRecibido).toContain("* sin hielo");
  });

  test("ejecutarServicioImpresion se recupera de fallos de API/impresora, reinicia el backoff y se apaga limpio con AbortSignal", async () => {
    const controller = new AbortController();
    const logs: string[] = [];
    const reportes: Array<{ id: string; resultado: string }> = [];
    let consultas = 0;

    const crearComanda = (id: string) => ({
      id,
      pedidoId: `ped-${id}`,
      numeroPedido: 1,
      mesaNumero: 4,
      mesaNombre: null,
      mesero: "Ana",
      nombreRestaurante: "Restaurante",
      enviadoEn: "2026-12-22T18:00:00.000Z",
      esCopia: false,
      intentos: 1,
      lineas: [{ nombre: "Pollo con papas", cantidad: 1, nota: null }],
    });

    const fetchFn = (async (
      input: string | URL | Request,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url.endsWith("/api/impresion/siguiente")) {
        consultas++;
        if (consultas === 1) {
          return new Response(JSON.stringify({ error: "API reiniciando" }), {
            status: 503,
          });
        }
        if (consultas === 2) {
          return new Response(
            JSON.stringify({ comanda: crearComanda("cmd-fallo") }),
            { status: 200 },
          );
        }
        if (consultas === 3) {
          return new Response(
            JSON.stringify({ comanda: crearComanda("cmd-ok-1") }),
            { status: 200 },
          );
        }
        if (consultas === 4) {
          return new Response(
            JSON.stringify({ comanda: crearComanda("cmd-ok-2") }),
            { status: 200 },
          );
        }
        if (consultas === 5) {
          // Cola vacía -> entra a esperar(intervaloMs) y abortamos en seguida para probar corte limpio
          queueMicrotask(() => setTimeout(() => controller.abort(), 15));
          return new Response(JSON.stringify({ comanda: null }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ comanda: null }), { status: 200 });
      }

      const body = JSON.parse(String(init?.body)) as { resultado: string };
      const id = url.split("/api/impresion/")[1]!.split("/")[0]!;
      reportes.push({ id, resultado: body.resultado });
      return new Response(
        JSON.stringify({
          comanda: {
            id,
            pedidoId: `ped-${id}`,
            estado: body.resultado === "impresa" ? "impresa" : "pendiente",
            esCopia: false,
            intentos: 1,
            ultimoError: null,
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    let envios = 0;
    const inicio = Date.now();
    await ejecutarServicioImpresion({
      apiUrl: "http://api.local",
      token: "tok-test",
      intervaloMs: 25,
      signal: controller.signal,
      log: (msg) => logs.push(msg),
      fetchFn,
      destino: {
        descripcion: "mock-loop",
        async enviar() {
          envios++;
          if (envios === 1) {
            return { resultado: "fallo", error: "Impresora sin papel" };
          }
          return { resultado: "impresa" };
        },
      },
    });
    const duracionMs = Date.now() - inicio;

    expect(consultas).toBe(5);
    expect(reportes).toEqual([
      { id: "cmd-fallo", resultado: "fallo" },
      { id: "cmd-ok-1", resultado: "impresa" },
      { id: "cmd-ok-2", resultado: "impresa" },
    ]);
    expect(logs.some((l) => l.includes("API reiniciando"))).toBe(true);
    expect(logs.some((l) => l.includes("cmd-fallo: fallo"))).toBe(true);
    expect(logs.some((l) => l.includes("Comanda cmd-ok-1 impresa"))).toBe(true);
    expect(logs.some((l) => l.includes("Comanda cmd-ok-2 impresa"))).toBe(true);
    expect(duracionMs).toBeLessThan(2000);
  });

  test("ejecutarServicioImpresion detiene el backoff largo de inmediato al recibir AbortSignal y no consulta si ya estaba abortado", async () => {
    const abortado = new AbortController();
    abortado.abort();
    let llamadas = 0;
    await ejecutarServicioImpresion({
      apiUrl: "http://api.local",
      token: "tok-test",
      intervaloMs: 5000,
      signal: abortado.signal,
      log: () => {},
      fetchFn: (async () => {
        llamadas++;
        return new Response(JSON.stringify({ comanda: null }), { status: 200 });
      }) as unknown as typeof fetch,
      destino: {
        descripcion: "mock-abortado",
        async enviar() {
          return { resultado: "impresa" };
        },
      },
    });
    expect(llamadas).toBe(0);

    const controller = new AbortController();
    const inicio = Date.now();
    await ejecutarServicioImpresion({
      apiUrl: "http://api.local",
      token: "tok-test",
      intervaloMs: 5000,
      signal: controller.signal,
      log: () => {},
      fetchFn: (async () => {
        setTimeout(() => controller.abort(), 20);
        throw new Error("Red caída");
      }) as unknown as typeof fetch,
      destino: {
        descripcion: "mock-corte-backoff",
        async enviar() {
          return { resultado: "impresa" };
        },
      },
    });
    // Sin el corte limpio del timer, el backoff habría esperado 10000 ms
    expect(Date.now() - inicio).toBeLessThan(1000);
  });
});
