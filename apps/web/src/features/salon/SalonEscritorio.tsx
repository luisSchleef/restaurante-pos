import { useMemo, useState } from "react";
import {
  Alert,
  Button,
  ColorSwatch,
  Group,
  Skeleton,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import type {
  AlertaAnulacionComanda,
  CuentaDetalle,
  MesaSalon,
  Producto,
} from "@/api/cliente";
import type { EstadoPedido } from "@/features/pedidos";
import {
  AlertasAnulacionSalon,
  type SolicitudCopia,
} from "./componentes/AlertasAnulacionSalon";
import { PanelDetalleEscritorio } from "./componentes/PanelDetalleEscritorio";
import { TarjetaMesa } from "./componentes/TarjetaMesa";
import { filtrarProductos } from "./salon";
import "./salonEscritorio.css";

export type FiltroSalon = "todas" | "por_entregar" | "por_cobrar" | "libre";
export type ModoDetalle = "detail" | "edit" | "review";

export type SalonListaEscritorio = {
  mesasVisibles: readonly MesaSalon[];
  alertasAnulacion?: readonly AlertaAnulacionComanda[];
  contadores: {
    total: number;
    porEntregar: number;
    porCobrar: number;
    libres: number;
  };
  cargando: boolean;
  error: boolean;
  alReintentar: () => void;
  filtro: FiltroSalon;
  alCambiarFiltro: (f: FiltroSalon) => void;
};

export type DetalleMesaEscritorio = {
  abierto: boolean;
  mesaIdSel: string | null;
  mesa: MesaSalon | null;
  modo: ModoDetalle;
  cuenta: CuentaDetalle | null;
  cuentaError: boolean;
  alReintentarCuenta: () => void;
  alCerrar: () => void;
  alSeleccionarMesa: (m: MesaSalon) => void;
  alCambiarModo: (m: ModoDetalle) => void;
};

export type AccionesSalonEscritorio = {
  ocupado: boolean;
  error: string | null;
  alAbrirEdicion: () => void;
  alEnviarRonda: () => void;
  alMarcarEntregado: (pedidoId: string) => void;
  alAbrirCobro: (mesa: MesaSalon) => void;
  alSolicitarCopia: (solicitud: SolicitudCopia) => void;
};

export function SalonEscritorio({
  salon,
  detalle,
  pedido,
  productos,
  acciones,
}: {
  salon: SalonListaEscritorio;
  detalle: DetalleMesaEscritorio;
  pedido: EstadoPedido;
  productos: readonly Producto[];
  acciones: AccionesSalonEscritorio;
}) {
  const [busqueda, setBusqueda] = useState("");
  const productosFiltrados = useMemo(
    () => filtrarProductos(productos, busqueda),
    [productos, busqueda],
  );
  const alertasAnulacion = salon.alertasAnulacion ?? [];
  const mesaSeleccionada = detalle.mesa;

  function seleccionarMesa(m: MesaSalon) {
    setBusqueda("");
    detalle.alSeleccionarMesa(m);
  }

  function abrirEdicion() {
    setBusqueda("");
    acciones.alAbrirEdicion();
  }

  return (
    <div className="salon-admin" data-detalle={detalle.abierto}>
      <Stack
        component="section"
        aria-label="Mesas del salón"
        className="salon-mesas"
        gap="md"
      >
        <Title order={1}>Salón</Title>
        <Group gap="xs" role="group" aria-label="Filtrar mesas">
          {(
            [
              ["todas", "Todas", salon.contadores.total, ""],
              [
                "por_entregar",
                "Por entregar",
                salon.contadores.porEntregar,
                "var(--hot)",
              ],
              [
                "por_cobrar",
                "Por cobrar",
                salon.contadores.porCobrar,
                "var(--mint)",
              ],
              ["libre", "Libres", salon.contadores.libres, "white"],
            ] as const
          ).map(([id, label, count, color]) => (
            <Button
              key={id}
              size="sm"
              px="sm"
              radius="xl"
              variant={salon.filtro === id ? "filled" : "default"}
              aria-pressed={salon.filtro === id}
              leftSection={color && <ColorSwatch size={12} color={color} />}
              onClick={() => salon.alCambiarFiltro(id)}
            >
              {label} {count}
            </Button>
          ))}
        </Group>
        <AlertasAnulacionSalon
          alertas={alertasAnulacion}
          alSolicitarCopia={acciones.alSolicitarCopia}
        />
        <div className="salon-grid">
          {salon.mesasVisibles.map((m) => (
            <TarjetaMesa
              key={m.mesaId}
              mesa={m}
              seleccionada={mesaSeleccionada?.mesaId === m.mesaId}
              alAbrir={() => seleccionarMesa(m)}
            />
          ))}
          {salon.cargando &&
            [1, 2, 3, 4, 5, 6, 7, 8].map((n) => <Skeleton key={n} h={134} />)}
        </div>
        {salon.error ? (
          <Alert color="red">
            No se pudieron cargar las mesas del salón.
            <Button variant="default" ml="xs" onClick={salon.alReintentar}>
              Reintentar
            </Button>
          </Alert>
        ) : (
          !salon.cargando &&
          !salon.mesasVisibles.length && (
            <Text c="dimmed">Sin mesas en esta vista.</Text>
          )
        )}
      </Stack>

      <PanelDetalleEscritorio
        detalle={detalle}
        pedido={pedido}
        productosFiltrados={productosFiltrados}
        busqueda={busqueda}
        alBuscar={setBusqueda}
        acciones={acciones}
        alAbrirEdicion={abrirEdicion}
      />
    </div>
  );
}
