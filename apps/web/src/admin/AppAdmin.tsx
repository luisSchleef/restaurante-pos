import { useRef, useState } from "react";
import { Box, Notification } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useConfiguracion, type Usuario } from "../api/cliente";
import { ESTADO_RONDA_VACIO, type EstadoRonda } from "../features/pedidos";
import {
  SalonMovil,
  useAvisoSalon,
  useConexionSalon,
  type ModoDetalle,
  type PantallaMovil,
} from "../features/salon";
import { ModalPerfil } from "../shared/componentes";
import { useHistorialMovil } from "../shared/lib/historialMovil";
import { AdminSalonEscritorio } from "./AdminSalonEscritorio";
import { BarraEscritorio } from "./componentes/BarraEscritorio";
import { MenuGestionMovil } from "./componentes/MenuGestionMovil";
import { ModalCopia } from "./componentes/ModalCopia";
import { ModalMesa } from "./componentes/ModalMesa";
import { ModalMesero } from "./componentes/ModalMesero";
import { ModalProducto } from "./componentes/ModalProducto";
import { SeccionConfiguracion } from "./componentes/SeccionConfiguracion";
import { SeccionMesas } from "./componentes/SeccionMesas";
import { SeccionMeseros } from "./componentes/SeccionMeseros";
import { SeccionProductos } from "./componentes/SeccionProductos";
import { SeccionVentas } from "./componentes/SeccionVentas";
import { SECCIONES, type Seccion } from "./constantes";
import { useGestionAdmin } from "./useGestionAdmin";
import "./admin.css";

export function AppAdmin({
  usuario,
  alSalir,
}: {
  usuario: Usuario;
  alSalir: () => void;
}) {
  const movil = Boolean(
    useMediaQuery("(max-width: 47.999em)", undefined, {
      getInitialValueInEffect: false,
    }),
  );
  const { enLinea, estadoConexion } = useConexionSalon(true);
  const configuracionQ = useConfiguracion();
  const nombreRestaurante =
    configuracionQ.data?.nombreRestaurante || "Restaurante";
  const zonaHoraria = configuracionQ.data?.zonaHoraria;
  const configuracionLista = !configuracionQ.isPending;
  const { aviso, notificar, limpiarAviso } = useAvisoSalon();

  const [menuAbierto, setMenuAbierto] = useState(false);
  const [verDetalle, setVerDetalle] = useState(false);
  const [seccion, setSeccion] = useState<Seccion>("salon");
  const [mesaIdSel, setMesaIdSel] = useState<string | null>(null);
  const [modo, setModo] = useState<ModoDetalle>("detail");
  const [pantallaMovil, setPantallaMovil] = useState<PantallaMovil>("home");
  const [volverAMovil, setVolverAMovil] = useState<"home" | "cobrar">("home");
  const [modalPerfil, setModalPerfil] = useState(false);
  const [ronda, setRonda] = useState<EstadoRonda>(ESTADO_RONDA_VACIO);

  const cerrarModalesSalonRef = useRef<() => void>(() => {});
  const cerrarModalesGestionRef = useRef<() => void>(() => {});

  function actualizarModo(siguiente: ModoDetalle) {
    setModo(siguiente);
    setPantallaMovil(
      siguiente === "review"
        ? "review"
        : siguiente === "edit"
          ? "edit"
          : "table",
    );
  }

  function actualizarPantallaMovil(siguiente: PantallaMovil) {
    setPantallaMovil(siguiente);
    if (siguiente === "review") {
      setModo("review");
      setVerDetalle(true);
    } else if (siguiente === "edit") {
      setModo("edit");
      setVerDetalle(true);
    } else if (siguiente === "table") {
      setModo("detail");
      setVerDetalle(true);
    } else {
      setModo("detail");
      setVerDetalle(false);
    }
  }

  const historialMovil = useHistorialMovil({
    activo: movil,
    vistaInicial: {
      pantalla: seccion !== "salon" ? "mas" : pantallaMovil,
      volverA: volverAMovil,
      mesaId: mesaIdSel,
      seccion,
    },
    alRestaurarVista: (vista) => {
      setSeccion(vista.seccion);
      setVolverAMovil(vista.volverA);
      setMesaIdSel(vista.mesaId);
      actualizarPantallaMovil(vista.pantalla);
    },
    alCerrarModales: () => {
      setModalPerfil(false);
      cerrarModalesGestionRef.current();
      cerrarModalesSalonRef.current();
    },
  });

  const gestion = useGestionAdmin({
    usuario,
    seccion,
    movil,
    nombreRestaurante,
    zonaHoraria,
    configuracionLista,
    historialMovil,
    notificar,
    alSalir,
  });
  cerrarModalesGestionRef.current = gestion.cerrarTodosLosModales;

  function renderGestion() {
    if (seccion === "ventas") {
      return (
        <SeccionVentas
          movil={movil}
          fecha={gestion.fechaVentas}
          fechaMaxima={gestion.hoyRestaurante}
          alCambiarFecha={(f) => {
            gestion.setFechaVentas(f);
            gestion.setVentasAbiertas({});
          }}
          datos={gestion.ventasQ.data}
          cargando={gestion.ventasQ.isPending}
          error={gestion.ventasQ.isError}
          alReintentar={() => void gestion.ventasQ.refetch()}
          ventasAbiertas={gestion.ventasAbiertas}
          alAlternarVenta={(id) =>
            gestion.setVentasAbiertas((prev) => ({ ...prev, [id]: !prev[id] }))
          }
          alSalir={alSalir}
        />
      );
    }
    if (seccion === "productos") {
      return (
        <SeccionProductos
          movil={movil}
          productos={gestion.adminProductosQ.data?.productos ?? []}
          error={gestion.adminProductosQ.isError}
          alReintentar={() => void gestion.adminProductosQ.refetch()}
          alNuevo={() => gestion.abrirModalProducto("nuevo")}
          alEditar={gestion.abrirModalProducto}
          alAlternar={(p) => void gestion.alternarProducto(p)}
        />
      );
    }
    if (seccion === "mesas") {
      return (
        <SeccionMesas
          movil={movil}
          mesas={gestion.adminMesasQ.data?.mesas ?? []}
          error={gestion.adminMesasQ.isError}
          alReintentar={() => void gestion.adminMesasQ.refetch()}
          alNueva={() => gestion.abrirModalMesa("nueva")}
          alEditar={gestion.abrirModalMesa}
          alAlternar={(id, act) => void gestion.alternarMesa(id, act)}
        />
      );
    }
    if (seccion === "meseros") {
      return (
        <SeccionMeseros
          movil={movil}
          meseros={gestion.adminMeserosQ.data?.meseros ?? []}
          error={gestion.adminMeserosQ.isError}
          alReintentar={() => void gestion.adminMeserosQ.refetch()}
          alNuevo={() => gestion.abrirModalMesero("nuevo")}
          alEditarNombre={(m) =>
            gestion.abrirModalMesero({ modo: "nombre", mesero: m })
          }
          alCambiarPin={(m) =>
            gestion.abrirModalMesero({ modo: "pin", mesero: m })
          }
          alAlternar={(m) => void gestion.alternarMesero(m)}
        />
      );
    }
    if (seccion === "configuracion") {
      return (
        <SeccionConfiguracion
          movil={movil}
          nombreActual={nombreRestaurante}
          nombreEditado={gestion.nombreEditado}
          zonaHoraria={zonaHoraria}
          error={gestion.errorConfig}
          ocupado={gestion.ocupado}
          alCambiarNombre={(v) => {
            gestion.setErrorConfig(null);
            gestion.setNombreEditado(v);
          }}
          alGuardar={(e) => void gestion.guardarConfiguracion(e)}
          alCambiarClave={gestion.cambiarClaveAdmin}
          notificar={notificar}
          alSalir={alSalir}
        />
      );
    }
    return null;
  }

  return (
    <>
      {movil ? (
        <SalonMovil
          usuario={usuario}
          alSalir={alSalir}
          enLinea={enLinea}
          estadoConexion={estadoConexion}
          administracion={{
            titulo:
              seccion === "salon"
                ? undefined
                : SECCIONES.find((s) => s.id === seccion)?.etiqueta,
            seccionId: seccion,
            volver: () => setSeccion("salon"),
            solicitarCopia: gestion.solicitarCopia,
            estadoCompartido: {
              pantalla: seccion !== "salon" ? "mas" : pantallaMovil,
              setPantalla: actualizarPantallaMovil,
              volverA: volverAMovil,
              setVolverA: setVolverAMovil,
              mesaIdActiva: mesaIdSel,
              setMesaIdActiva: setMesaIdSel,
              estadoRonda: { estado: ronda, setEstado: setRonda },
              historial: historialMovil,
              registrarCierreModales: (fn) => {
                cerrarModalesSalonRef.current = fn;
              },
            },
            contenido: (
              <Box pt="md">
                {seccion === "salon" ? (
                  <MenuGestionMovil
                    alSeleccionar={(id) =>
                      historialMovil.empujarVista({
                        pantalla: "mas",
                        volverA: "home",
                        mesaId: null,
                        seccion: id,
                      })
                    }
                  />
                ) : (
                  renderGestion()
                )}
              </Box>
            ),
          }}
        />
      ) : (
        <BarraEscritorio
          nombreRestaurante={nombreRestaurante}
          usuario={usuario}
          enLinea={enLinea}
          estadoConexion={estadoConexion}
          seccion={seccion}
          menuAbierto={menuAbierto}
          alAbrirMenu={() => setMenuAbierto(true)}
          alCerrarMenu={() => setMenuAbierto(false)}
          alSeleccionarSeccion={(id) => {
            setSeccion(id);
            setModo("detail");
            setPantallaMovil(id === "salon" ? "home" : "mas");
            setMenuAbierto(false);
            setVerDetalle(false);
          }}
          alAbrirPerfil={() => setModalPerfil(true)}
        >
          {seccion === "salon" ? (
            <AdminSalonEscritorio
              usuario={usuario}
              mesaIdSel={mesaIdSel}
              alSeleccionarMesaId={setMesaIdSel}
              modo={modo}
              alCambiarModo={actualizarModo}
              verDetalle={verDetalle}
              alCambiarVerDetalle={setVerDetalle}
              estadoRonda={{ estado: ronda, setEstado: setRonda }}
              ocupadoExterno={gestion.ocupado}
              notificar={notificar}
              alSalir={alSalir}
              alSolicitarCopia={gestion.solicitarCopia}
            />
          ) : (
            renderGestion()
          )}
        </BarraEscritorio>
      )}

      {aviso ? (
        <Notification
          role="status"
          aria-live="polite"
          pos="fixed"
          bottom={movil ? "calc(88px + env(safe-area-inset-bottom, 0px))" : 20}
          left="50%"
          w="min(92vw, 440px)"
          style={{ transform: "translateX(-50%)", zIndex: 150 }}
          onClose={limpiarAviso}
          closeButtonProps={{ "aria-label": "Cerrar aviso", size: 48 }}
        >
          {aviso}
        </Notification>
      ) : null}

      {!movil && (
        <ModalPerfil
          abierto={modalPerfil}
          titulo={usuario.nombre}
          varianteBoton="default"
          alCerrar={() => setModalPerfil(false)}
          alAntesDeSalir={() => setModalPerfil(false)}
          alSalir={alSalir}
        />
      )}

      <ModalProducto
        estado={gestion.modalProducto}
        ocupado={gestion.ocupado}
        error={gestion.errorModal}
        alCerrar={gestion.cerrarModalProducto}
        alGuardar={(e) => void gestion.guardarProducto(e)}
      />

      <ModalMesa
        estado={gestion.modalMesa}
        siguienteNumero={gestion.siguienteNumeroMesa}
        ocupado={gestion.ocupado}
        error={gestion.errorModal}
        alCerrar={gestion.cerrarModalMesa}
        alGuardar={(e) => void gestion.guardarMesa(e)}
      />

      <ModalMesero
        estado={gestion.modalMesero}
        ocupado={gestion.ocupado}
        error={gestion.errorModal}
        alCerrar={gestion.cerrarModalMesero}
        alGuardar={(e) => void gestion.guardarMesero(e)}
      />

      <ModalCopia
        estado={gestion.modalCopia}
        ocupado={gestion.ocupado}
        error={gestion.errorModal}
        alCerrar={gestion.cerrarModalCopia}
        alConfirmar={() => void gestion.confirmarCopia()}
      />
    </>
  );
}
