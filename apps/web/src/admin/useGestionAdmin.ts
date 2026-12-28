import type { SolicitudCambiarClaveAdmin } from "@mesa-pos/contracts";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  ErrorApi,
  type MeseroAdmin,
  type Producto,
  type Usuario,
} from "../api/cliente";
import {
  invalidarSalonPorRol,
  manejarErrorNoAutorizado,
} from "../features/salon";
import {
  etiquetaMesa,
  hoyLocal,
  msHastaProximoChequeoDia,
  numMesa,
} from "../shared/lib/formato";
import type { ControladorHistorial } from "../shared/lib/historialMovil";
import type {
  ModalCopiaEstado,
  ModalMesaEstado,
  ModalMeseroEstado,
  ModalProductoEstado,
  Seccion,
} from "./constantes";

export function useGestionAdmin({
  usuario,
  seccion,
  movil,
  nombreRestaurante,
  zonaHoraria,
  configuracionLista,
  historialMovil,
  notificar,
  alSalir,
}: {
  usuario: Usuario;
  seccion: Seccion;
  movil: boolean;
  nombreRestaurante: string;
  zonaHoraria?: string;
  configuracionLista: boolean;
  historialMovil: ControladorHistorial;
  notificar: (msg: string) => void;
  alSalir: () => void;
}) {
  const qc = useQueryClient();
  const [nombreEditado, setNombreEditado] = useState(nombreRestaurante);
  const [errorConfig, setErrorConfig] = useState<string | null>(null);
  const [hoyRestaurante, setHoyRestaurante] = useState(() =>
    configuracionLista ? hoyLocal(zonaHoraria) : "",
  );
  const [fechaSeleccionada, setFechaSeleccionada] = useState<string | null>(
    null,
  );
  const [ventasAbiertas, setVentasAbiertas] = useState<Record<string, boolean>>(
    {},
  );
  const [ocupado, setOcupado] = useState(false);

  const [modalProducto, setModalProducto] = useState<ModalProductoEstado>(null);
  const [modalMesa, setModalMesa] = useState<ModalMesaEstado>(null);
  const [modalMesero, setModalMesero] = useState<ModalMeseroEstado>(null);
  const [modalCopia, setModalCopia] = useState<ModalCopiaEstado>(null);
  const [errorModal, setErrorModal] = useState<string | null>(null);

  useEffect(() => {
    setNombreEditado(nombreRestaurante);
  }, [nombreRestaurante]);

  useEffect(() => {
    if (!configuracionLista) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const actualizarHoy = () => {
      const ahora = new Date();
      const hoy = hoyLocal(zonaHoraria, ahora);
      setHoyRestaurante((prev) => (prev === hoy ? prev : hoy));
      clearTimeout(timer);
      timer = setTimeout(
        actualizarHoy,
        msHastaProximoChequeoDia(zonaHoraria, ahora),
      );
    };

    const alVolverFoco = () => {
      if (document.visibilityState !== "hidden") actualizarHoy();
    };

    actualizarHoy();
    window.addEventListener("focus", alVolverFoco);
    document.addEventListener("visibilitychange", alVolverFoco);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", alVolverFoco);
      document.removeEventListener("visibilitychange", alVolverFoco);
    };
  }, [configuracionLista, zonaHoraria]);

  const fechaVentas = fechaSeleccionada ?? hoyRestaurante;

  function setFechaVentas(fecha: string) {
    setFechaSeleccionada(fecha === hoyRestaurante ? null : fecha);
  }

  const ventasQ = useQuery({
    queryKey: ["ventas", fechaVentas],
    queryFn: () => api.ventas(fechaVentas),
    enabled: seccion === "ventas" && Boolean(fechaVentas),
  });
  const adminProductosQ = useQuery({
    queryKey: ["admin", "productos"],
    queryFn: api.adminProductos,
    enabled: seccion === "productos",
  });
  const adminMesasQ = useQuery({
    queryKey: ["admin", "mesas"],
    queryFn: api.adminMesas,
    enabled: seccion === "mesas",
  });
  const adminMeserosQ = useQuery({
    queryKey: ["admin", "meseros"],
    queryFn: api.adminMeseros,
    enabled: seccion === "meseros",
  });

  const siguienteNumeroMesa = useMemo(() => {
    const lista = adminMesasQ.data?.mesas ?? [];
    return lista.reduce((m, t) => Math.max(m, t.numero), 0) + 1;
  }, [adminMesasQ.data]);

  function chequear401(err: unknown): boolean {
    return manejarErrorNoAutorizado(err, alSalir);
  }

  function refrescarSalon() {
    invalidarSalonPorRol(qc, usuario.rol);
  }

  function cerrarTodosLosModales() {
    setModalProducto(null);
    setModalMesa(null);
    setModalMesero(null);
    setModalCopia(null);
  }

  function abrirModalProducto(valor: Exclude<ModalProductoEstado, null>) {
    setErrorModal(null);
    setModalProducto(valor);
    if (movil) historialMovil.abrirModal("producto");
  }
  function cerrarModalProducto() {
    setModalProducto(null);
    if (movil) historialMovil.cerrarModal();
  }

  function abrirModalMesa(valor: Exclude<ModalMesaEstado, null>) {
    setErrorModal(null);
    setModalMesa(valor);
    if (movil) historialMovil.abrirModal("mesa");
  }
  function cerrarModalMesa() {
    setModalMesa(null);
    if (movil) historialMovil.cerrarModal();
  }

  function abrirModalMesero(valor: Exclude<ModalMeseroEstado, null>) {
    setErrorModal(null);
    setModalMesero(valor);
    if (movil) historialMovil.abrirModal("mesero");
  }
  function cerrarModalMesero() {
    setModalMesero(null);
    if (movil) historialMovil.cerrarModal();
  }

  function solicitarCopia(solicitud: NonNullable<ModalCopiaEstado>) {
    setErrorModal(null);
    setModalCopia(solicitud);
    if (movil) historialMovil.abrirModal("copia");
  }
  function cerrarModalCopia() {
    setModalCopia(null);
    if (movil) historialMovil.cerrarModal();
  }

  async function guardarProducto(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!modalProducto || ocupado) return;
    const fd = new FormData(e.currentTarget);
    const nombre = String(fd.get("nombre") ?? "").trim();
    const precio = Number(fd.get("precio"));
    setOcupado(true);
    setErrorModal(null);
    try {
      if (modalProducto === "nuevo") {
        await api.crearProducto({ nombre, precio });
      } else {
        await api.editarProducto(modalProducto.id, { nombre, precio });
      }
      cerrarModalProducto();
      void qc.invalidateQueries({ queryKey: ["admin", "productos"] });
      void qc.invalidateQueries({ queryKey: ["productos"] });
      notificar("Producto guardado");
    } catch (err) {
      if (chequear401(err)) return;
      setErrorModal(
        err instanceof ErrorApi ? err.message : "No se pudo guardar",
      );
    } finally {
      setOcupado(false);
    }
  }

  async function alternarProducto(p: Producto) {
    try {
      await api.editarProducto(p.id, { activo: !p.activo });
      void qc.invalidateQueries({ queryKey: ["admin", "productos"] });
      void qc.invalidateQueries({ queryKey: ["productos"] });
      notificar(p.activo ? "Producto desactivado" : "Producto activado");
    } catch (err) {
      if (chequear401(err)) return;
      notificar(err instanceof ErrorApi ? err.message : "Error al actualizar");
    }
  }

  async function guardarMesa(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!modalMesa || ocupado) return;
    const fd = new FormData(e.currentTarget);
    const nombre = String(fd.get("nombre") ?? "").trim();
    setOcupado(true);
    setErrorModal(null);
    try {
      if (modalMesa === "nueva") {
        const numero = Number(fd.get("numero"));
        await api.crearMesa({ numero, nombre: nombre || null });
        notificar(`${etiquetaMesa(numero, nombre)} agregada`);
      } else {
        await api.editarMesa(modalMesa.id, { nombre: nombre || null });
        notificar(`Mesa ${numMesa(modalMesa.numero)} actualizada`);
      }
      cerrarModalMesa();
      refrescarSalon();
    } catch (err) {
      if (chequear401(err)) return;
      setErrorModal(
        err instanceof ErrorApi ? err.message : "No se pudo guardar la mesa",
      );
    } finally {
      setOcupado(false);
    }
  }

  async function alternarMesa(id: string, activa: boolean) {
    try {
      await api.editarMesa(id, { activa: !activa });
      refrescarSalon();
      notificar(activa ? "Mesa desactivada" : "Mesa activada");
    } catch (err) {
      if (chequear401(err)) return;
      notificar(err instanceof ErrorApi ? err.message : "No se pudo cambiar");
    }
  }

  async function guardarMesero(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!modalMesero || ocupado) return;
    const fd = new FormData(e.currentTarget);
    setOcupado(true);
    setErrorModal(null);
    try {
      if (modalMesero === "nuevo") {
        const nombre = String(fd.get("nombre") ?? "").trim();
        const pin = String(fd.get("pin") ?? "").trim();
        await api.crearMesero({ nombre, pin });
        notificar("Mesero creado");
      } else if (modalMesero.modo === "nombre") {
        const nombre = String(fd.get("nombre") ?? "").trim();
        await api.editarMesero(modalMesero.mesero.id, { nombre });
        refrescarSalon();
        notificar("Nombre del mesero actualizado");
      } else {
        const pin = String(fd.get("pin") ?? "").trim();
        await api.cambiarPinMesero(modalMesero.mesero.id, pin);
        notificar(`PIN de ${modalMesero.mesero.nombre} actualizado`);
      }
      cerrarModalMesero();
      void qc.invalidateQueries({ queryKey: ["admin", "meseros"] });
    } catch (err) {
      if (chequear401(err)) return;
      setErrorModal(
        err instanceof ErrorApi ? err.message : "No se pudo guardar",
      );
    } finally {
      setOcupado(false);
    }
  }

  async function alternarMesero(m: MeseroAdmin) {
    try {
      await api.editarMesero(m.id, { activo: !m.activo });
      void qc.invalidateQueries({ queryKey: ["admin", "meseros"] });
      notificar(
        m.activo
          ? `Acceso de ${m.nombre} desactivado`
          : `Acceso de ${m.nombre} activado`,
      );
    } catch (err) {
      if (chequear401(err)) return;
      notificar(err instanceof ErrorApi ? err.message : "Error al actualizar");
    }
  }

  async function confirmarCopia() {
    if (!modalCopia || ocupado) return;
    setOcupado(true);
    setErrorModal(null);
    try {
      const { numero, mesaNumero, anulacionTipo, accion, comandaId, pedidoId } =
        modalCopia;
      const esVerificar = accion === "verificar" && Boolean(comandaId);
      if (esVerificar && comandaId) {
        await api.verificarComanda(comandaId);
      } else if (comandaId) {
        await api.reimprimirComanda(comandaId);
      } else {
        await api.reimprimirPedido(pedidoId);
      }
      cerrarModalCopia();
      refrescarSalon();
      notificar(
        esVerificar
          ? `Mesa ${numMesa(mesaNumero)} · Anulación de pedido #${numero} marcada como verificada`
          : `Mesa ${numMesa(mesaNumero)} · Copia de ${anulacionTipo ? "anulación" : "pedido"} #${numero} en cola`,
      );
    } catch (err) {
      if (chequear401(err)) return;
      setErrorModal(
        err instanceof ErrorApi
          ? err.message
          : modalCopia.accion === "verificar"
            ? "No se pudo marcar como verificada"
            : "No se pudo emitir la copia",
      );
    } finally {
      setOcupado(false);
    }
  }

  async function guardarConfiguracion(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const limpio = nombreEditado.trim();
    if (!limpio || ocupado) return;
    setOcupado(true);
    setErrorConfig(null);
    try {
      const { configuracion } = await api.actualizarConfiguracion({
        nombreRestaurante: limpio,
      });
      qc.setQueryData(["configuracion"], configuracion);
      setNombreEditado(configuracion.nombreRestaurante);
      notificar("Nombre del restaurante actualizado");
    } catch (err) {
      if (chequear401(err)) return;
      setErrorConfig(
        err instanceof ErrorApi
          ? err.message
          : "No se pudo guardar la configuración",
      );
    } finally {
      setOcupado(false);
    }
  }

  async function cambiarClaveAdmin(datos: SolicitudCambiarClaveAdmin) {
    try {
      await api.cambiarClaveAdmin(datos);
      alSalir();
    } catch (err) {
      if (chequear401(err)) return;
      throw err;
    }
  }

  return {
    ventasQ,
    adminProductosQ,
    adminMesasQ,
    adminMeserosQ,
    fechaVentas,
    hoyRestaurante,
    setFechaVentas,
    ventasAbiertas,
    setVentasAbiertas,
    nombreEditado,
    setNombreEditado,
    errorConfig,
    setErrorConfig,
    ocupado,
    modalProducto,
    modalMesa,
    modalMesero,
    modalCopia,
    errorModal,
    setErrorModal,
    siguienteNumeroMesa,
    cerrarTodosLosModales,
    abrirModalProducto,
    cerrarModalProducto,
    abrirModalMesa,
    cerrarModalMesa,
    abrirModalMesero,
    cerrarModalMesero,
    solicitarCopia,
    cerrarModalCopia,
    guardarProducto,
    alternarProducto,
    guardarMesa,
    alternarMesa,
    guardarMesero,
    alternarMesero,
    confirmarCopia,
    guardarConfiguracion,
    cambiarClaveAdmin,
  };
}
