import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Box, Center, Paper, Stack, Text } from "@mantine/core";
import type { MesaSalon, Usuario } from "../../api/cliente";
import { AnimatedContent, ModalPerfil } from "../../shared/componentes";
import { cantidadEnBorrador } from "../../shared/lib/borradores";
import { ModalCobro } from "../cobros";
import type { SolicitudCopia } from "./componentes/AlertasAnulacionSalon";
import { BarraInferiorMovil } from "./componentes/BarraInferiorMovil";
import { CambiosPedido } from "./componentes/CambiosPedido";
import { EditorPedido } from "./componentes/EditorPedido";
import { EncabezadoMovil } from "./componentes/EncabezadoMovil";
import { ModalAnularPedido } from "./componentes/ModalAnularPedido";
import { PieAccionesMovil } from "./componentes/PieAccionesMovil";
import { RevisorPedido } from "./componentes/RevisorPedido";
import { VistaDetalleMesa } from "./componentes/VistaDetalleMesa";
import { VistaPendientes } from "./componentes/VistaPendientes";
import { VistaPorCobrar } from "./componentes/VistaPorCobrar";
import { VistaSalon } from "./componentes/VistaSalon";
import { useAccionesSalonMovil } from "./useAccionesSalonMovil";
import { useConsultasSalon, useCuentaSalon } from "./useConsultasSalon";
import { useFocoSalonMovil } from "./useFocoSalonMovil";
import {
  esPantallaRaizMovil,
  resolverPantallaAnteriorMovil,
  resolverTituloSalonMovil,
  useNavegacionSalonMovil,
  type EstadoSalonCompartido,
  type PantallaMovil,
} from "./useNavegacionSalonMovil";
import "./salonMovil.css";

export type { EstadoSalonCompartido, PantallaMovil };

export type AdministracionMovil = {
  titulo?: string;
  seccionId?: string;
  contenido: ReactNode;
  volver: () => void;
  solicitarCopia: (solicitud: SolicitudCopia) => void;
  estadoCompartido?: EstadoSalonCompartido;
};

export function SalonMovil({
  usuario,
  alSalir,
  enLinea,
  estadoConexion,
  administracion,
}: {
  usuario: Usuario;
  alSalir: () => void;
  enLinea: boolean;
  estadoConexion: string;
  administracion?: AdministracionMovil;
}) {
  const compartido = administracion?.estadoCompartido;
  const [busqueda, setBusqueda] = useState("");
  const [modalPerfil, setModalPerfil] = useState(false);

  const limpiarErrorEnvioRef = useRef<() => void>(() => {});
  const cerrarModalesAccionRef = useRef<() => void>(() => {});

  const limpiarErrorEnvio = useCallback(() => {
    limpiarErrorEnvioRef.current();
  }, []);

  const cerrarModalesLocales = useCallback(() => {
    setModalPerfil(false);
    cerrarModalesAccionRef.current();
  }, []);

  const {
    pantalla,
    setPantalla,
    volverA,
    mesaIdActiva,
    setMesaIdActiva,
    historial,
  } = useNavegacionSalonMovil({
    compartido,
    tieneTituloAdmin: Boolean(administracion?.titulo),
    alLimpiarErrorEnvio: limpiarErrorEnvio,
    alCerrarModales: cerrarModalesLocales,
  });

  const {
    mesasQ,
    pendientesQ,
    productosQ,
    mesas,
    alertasAnulacion,
    pendientes,
    productos,
    mesasOrdenadas,
    mesasPorCobrar,
    porEntregar,
    porCobrar,
    libres,
    productosFiltrados,
    refrescarSalon,
  } = useConsultasSalon({
    rol: usuario.rol,
    incluirPendientes: true,
    busqueda,
  });

  const mesaActiva = useMemo(
    () => mesas.find((m) => m.mesaId === mesaIdActiva) ?? null,
    [mesas, mesaIdActiva],
  );
  const { cuentaQ, cuenta } = useCuentaSalon(mesaActiva?.cuentaId);

  const {
    aviso,
    pedido,
    envioRonda,
    anulacion,
    cobro,
    enviando,
    entregar,
    cerrarModalesAccion,
  } = useAccionesSalonMovil({
    usuario,
    pantalla,
    mesas,
    mesaActiva,
    productos,
    estadoRonda: compartido?.estadoRonda,
    historial,
    setMesaIdActiva,
    refrescarSalon,
    alSalir,
  });

  limpiarErrorEnvioRef.current = envioRonda.limpiarError;
  cerrarModalesAccionRef.current = cerrarModalesAccion;

  const { h1Ref, recordarFocoMesa } = useFocoSalonMovil({
    pantalla,
    mesaIdActiva,
    tituloAdmin: administracion?.titulo,
    seccionIdAdmin: administracion?.seccionId,
  });

  function abrirMesa(mesa: MesaSalon, origen: "home" | "cobrar") {
    recordarFocoMesa(mesa.mesaId);
    setBusqueda("");
    envioRonda.limpiarError();
    pedido.iniciar(mesa);
    historial.empujarVista({
      pantalla: mesa.cuentaId ? "table" : "edit",
      volverA: origen,
      mesaId: mesa.mesaId,
      seccion: "salon",
    });
  }

  const enGestion = pantalla === "mas";
  const esRaiz = esPantallaRaizMovil(pantalla);
  const titulo = resolverTituloSalonMovil({
    pantalla,
    mesaActiva,
    tituloAdmin: administracion?.titulo,
  });
  const unidadesBorrador = pedido.borrador
    ? cantidadEnBorrador(pedido.borrador)
    : 0;
  const puedeCobrar =
    pantalla === "table" &&
    mesaActiva?.estado === "por_cobrar" &&
    mesaActiva.total > 0;

  return (
    <Center mih="100dvh" bg="var(--surface-frame)">
      <Stack className="mesero-app" gap={0} bg="var(--cream)" pos="relative">
        <EncabezadoMovil
          h1Ref={h1Ref}
          esRaiz={esRaiz}
          esAdministracion={Boolean(administracion)}
          tieneSubtituloAdmin={Boolean(administracion?.titulo)}
          titulo={titulo}
          mostrarPerfil={pantalla !== "review"}
          usuario={usuario}
          alVolver={() => {
            envioRonda.limpiarError();
            historial.retroceder(() => {
              if (enGestion) {
                administracion?.volver();
                return;
              }
              setPantalla(
                resolverPantallaAnteriorMovil({
                  pantalla,
                  volverA,
                  tieneCuentaActiva: Boolean(mesaActiva?.cuentaId),
                }),
              );
            });
          }}
          alAbrirPerfil={() => {
            setModalPerfil(true);
            historial.abrirModal("perfil");
          }}
        />

        {!enLinea && (
          <Text
            role="status"
            bg="var(--warning)"
            c="white"
            ta="center"
            size="sm"
            fw={700}
            p="xs"
          >
            {estadoConexion} · Puedes editar borradores y enviar al reconectar.
          </Text>
        )}

        <Box
          component="main"
          key={administracion?.titulo ?? pantalla}
          flex={1}
          className="mesero-contenido"
        >
          <AnimatedContent distance={6} durationMs={180}>
            {enGestion && administracion?.contenido}
            {pantalla === "home" && (
              <VistaSalon
                mesas={mesasOrdenadas}
                alertasAnulacion={alertasAnulacion}
                porEntregar={porEntregar}
                porCobrar={porCobrar}
                libres={libres}
                cargando={mesasQ.isLoading}
                error={mesasQ.isError}
                alReintentar={() => void mesasQ.refetch()}
                alAbrirMesa={(m) => abrirMesa(m, "home")}
                alSolicitarCopia={administracion?.solicitarCopia}
              />
            )}
            {pantalla === "pending" && (
              <VistaPendientes
                pendientes={pendientes}
                cargando={pendientesQ.isLoading}
                error={pendientesQ.isError}
                rolUsuario={usuario.rol}
                enviando={enviando}
                alReintentar={() => void pendientesQ.refetch()}
                alVerMesas={() => historial.irATab("home")}
                alSolicitarCopia={administracion?.solicitarCopia}
                alAnular={anulacion.abrir}
                alEntregar={entregar}
              />
            )}
            {pantalla === "cobrar" && (
              <VistaPorCobrar
                mesas={mesasPorCobrar}
                cargando={mesasQ.isLoading}
                error={mesasQ.isError}
                enviando={enviando}
                alReintentar={() => void mesasQ.refetch()}
                alVerMesas={() => historial.irATab("home")}
                alVerCuenta={(m) => abrirMesa(m, "cobrar")}
                alCobrar={cobro.abrir}
              />
            )}
            {pantalla === "table" && mesaActiva && (
              <VistaDetalleMesa
                mesa={mesaActiva}
                cuenta={cuenta}
                error={cuentaQ.isError}
                rolUsuario={usuario.rol}
                enviando={enviando}
                alReintentar={() => void cuentaQ.refetch()}
                alSolicitarCopia={administracion?.solicitarCopia}
                alAnular={anulacion.abrir}
                alEntregar={entregar}
              />
            )}
            {!esRaiz && !mesaActiva && (
              <Alert color="red">
                Esta mesa ya no está disponible. Vuelve al salón.
              </Alert>
            )}
            {mesaActiva && (pantalla === "edit" || pantalla === "review") && (
              <CambiosPedido
                pedido={pedido}
                alEditar={() => {
                  envioRonda.limpiarError();
                  if (pantalla === "review") {
                    historial.retroceder(() => setPantalla("edit"));
                  } else {
                    setPantalla("edit");
                  }
                }}
              />
            )}
            {pantalla === "edit" && mesaActiva && (
              <EditorPedido
                productos={productosFiltrados}
                borrador={pedido.borrador}
                busqueda={busqueda}
                alBuscar={setBusqueda}
                alCambiarCantidad={pedido.cambiarCantidad}
                cargando={productosQ.isLoading}
                error={productosQ.isError}
                alReintentar={() => void productosQ.refetch()}
              />
            )}
            {pantalla === "review" && mesaActiva && (
              <RevisorPedido
                lineas={pedido.lineasBorrador}
                alCambiarNota={pedido.cambiarNota}
                mesaNumero={mesaActiva.numero}
                mesaNombre={mesaActiva.nombre}
                total={pedido.totalBorrador}
                error={envioRonda.error}
              />
            )}
          </AnimatedContent>
        </Box>

        {esRaiz ? (
          <BarraInferiorMovil
            pantalla={pantalla}
            esAdministracion={Boolean(administracion)}
            cantidadPendientes={pendientes.length}
            cantidadPorCobrar={porCobrar}
            alSeleccionarTab={(tab) => historial.irATab(tab)}
          />
        ) : (
          <PieAccionesMovil
            pantalla={pantalla}
            mesaActiva={mesaActiva}
            puedeCobrar={puedeCobrar}
            borrador={{
              unidades: unidadesBorrador,
              total: pedido.totalBorrador,
              cantidadLineas: pedido.lineasBorrador.length,
              bloqueado: pedido.bloqueado,
            }}
            enviando={enviando}
            alNuevaRonda={(mesa) => {
              setBusqueda("");
              pedido.iniciar(mesa);
              historial.empujarVista({
                pantalla: "edit",
                volverA,
                mesaId: mesa.mesaId,
                seccion: "salon",
              });
            }}
            alCobrar={cobro.abrir}
            alRevisar={() =>
              historial.empujarVista({
                pantalla: "review",
                volverA,
                mesaId: mesaActiva?.mesaId ?? null,
                seccion: "salon",
              })
            }
            alEnviar={() => {
              if (!enviando) void envioRonda.enviarRonda();
            }}
          />
        )}

        {aviso && (
          <Paper
            role="status"
            aria-live="polite"
            className="mesero-aviso"
            bg="var(--ink)"
            c="white"
            p="sm"
            shadow="md"
            ta="center"
            fw={600}
          >
            {aviso}
          </Paper>
        )}
      </Stack>

      <ModalPerfil
        abierto={modalPerfil}
        titulo={`${usuario.nombre} · ${usuario.rol === "mesero" ? "Mesero" : "Administración"}`}
        alCerrar={() => {
          setModalPerfil(false);
          historial.cerrarModal();
        }}
        alAntesDeSalir={() => {
          setModalPerfil(false);
          historial.volverAHome();
        }}
        alSalir={alSalir}
      />

      <ModalAnularPedido
        objetivo={anulacion.objetivo}
        enviando={enviando}
        alCerrar={() => {
          anulacion.cerrar();
          historial.cerrarModal();
        }}
        alConfirmar={(seleccion) => {
          if (!enviando) void anulacion.confirmar(seleccion);
        }}
      />

      <ModalCobro
        abierto={cobro.abierto}
        bloqueado={cobro.bloqueado}
        mesaNumero={cobro.mesa?.numero ?? 0}
        mesaNombre={cobro.mesa?.nombre}
        total={cobro.mesa?.total ?? 0}
        cargando={enviando}
        error={cobro.error}
        alCerrar={() => {
          cobro.cerrar();
          historial.cerrarModal();
        }}
        alConfirmar={(medio) => {
          if (!enviando) void cobro.confirmar(medio);
        }}
      />
    </Center>
  );
}
