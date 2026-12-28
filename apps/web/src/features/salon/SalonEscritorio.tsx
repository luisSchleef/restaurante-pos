import { useMemo, useState } from "react";
import {
  Alert,
  Box,
  Button,
  ColorSwatch,
  Group,
  Paper,
  Skeleton,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import type {
  AlertaAnulacionComanda,
  CuentaDetalle,
  MesaSalon,
  Producto,
} from "../../api/cliente";
import {
  AnimatedContent,
  AnimatedList,
  Counter,
  Icono,
} from "../../shared/componentes";
import {
  etiquetaMesa,
  horaLocal,
  numMesa,
  pesos,
} from "../../shared/lib/formato";
import type { EstadoPedido } from "../pedidos";
import {
  AlertasAnulacionSalon,
  type SolicitudCopia,
} from "./componentes/AlertasAnulacionSalon";
import { CambiosPedido } from "./componentes/CambiosPedido";
import { EditorPedido } from "./componentes/EditorPedido";
import { RevisorPedido } from "./componentes/RevisorPedido";
import { TarjetaMesa } from "./componentes/TarjetaMesa";
import { TarjetaPedido } from "./componentes/TarjetaPedido";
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
  const {
    borrador,
    cambiarCantidad,
    cambiarNota,
    lineasBorrador,
    totalBorrador,
  } = pedido;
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

      <Paper
        component="aside"
        aria-label="Detalle de mesa"
        className="salon-detalle"
        withBorder
      >
        <Button
          hiddenFrom="md"
          fullWidth
          variant="subtle"
          onClick={detalle.alCerrar}
          leftSection={<Icono nombre="back" />}
        >
          Volver al salón
        </Button>
        {!mesaSeleccionada ? (
          <Text c="dimmed" p="xl" ta="center">
            {detalle.mesaIdSel
              ? "Esta mesa ya no está disponible. Selecciona otra mesa."
              : "Sin mesa seleccionada"}
          </Text>
        ) : (
          <>
            <Box p="md" style={{ borderBottom: "1px solid var(--line)" }}>
              <Group justify="space-between" gap="xs">
                <Title order={2} size="h3">
                  {detalle.modo === "edit"
                    ? "Nuevo pedido"
                    : detalle.modo === "review"
                      ? "Revisar pedido"
                      : etiquetaMesa(
                          mesaSeleccionada.numero,
                          mesaSeleccionada.nombre,
                        )}
                </Title>
                {detalle.modo !== "detail" ? (
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() =>
                      detalle.alCambiarModo(
                        detalle.modo === "review" ? "edit" : "detail",
                      )
                    }
                    leftSection={<Icono nombre="back" />}
                  >
                    Volver
                  </Button>
                ) : null}
              </Group>
              <Text c="dimmed" size="sm">
                {detalle.modo !== "detail"
                  ? etiquetaMesa(
                      mesaSeleccionada.numero,
                      mesaSeleccionada.nombre,
                    )
                  : mesaSeleccionada.abiertaEn
                    ? `${mesaSeleccionada.nombre ? `Mesa ${numMesa(mesaSeleccionada.numero)} · ` : ""}Abierta a las ${horaLocal(mesaSeleccionada.abiertaEn)}`
                    : `${mesaSeleccionada.nombre ? `Mesa ${numMesa(mesaSeleccionada.numero)} · ` : ""}Sin cuenta abierta`}
              </Text>
            </Box>

            <div
              className="salon-pedidos"
              key={mesaSeleccionada.mesaId + detalle.modo}
            >
              <AnimatedContent distance={6} durationMs={180}>
                {detalle.modo !== "detail" && (
                  <CambiosPedido
                    pedido={pedido}
                    alEditar={() => detalle.alCambiarModo("edit")}
                  />
                )}
                {acciones.error && (
                  <Alert mb="md" color="red">
                    {acciones.error}
                  </Alert>
                )}
                {detalle.modo === "edit" ? (
                  <EditorPedido
                    variante="escritorio"
                    productos={productosFiltrados}
                    borrador={borrador}
                    busqueda={busqueda}
                    alBuscar={setBusqueda}
                    alCambiarCantidad={cambiarCantidad}
                  />
                ) : detalle.modo === "review" ? (
                  <RevisorPedido
                    variante="escritorio"
                    lineas={lineasBorrador}
                    alCambiarNota={cambiarNota}
                  />
                ) : !mesaSeleccionada.cuentaId ? (
                  <Stack gap="xs" align="center" c="dimmed" py={60}>
                    <ThemeIcon size={56} variant="light" radius="xl">
                      <Icono nombre="table" />
                    </ThemeIcon>
                    <Text>Mesa disponible</Text>
                  </Stack>
                ) : detalle.cuentaError ? (
                  <Alert color="red">
                    No se pudo cargar el detalle de esta mesa.
                    <Button
                      variant="default"
                      mt="sm"
                      onClick={detalle.alReintentarCuenta}
                    >
                      Reintentar
                    </Button>
                  </Alert>
                ) : !detalle.cuenta ? (
                  <Stack aria-busy="true" aria-label="Cargando detalle">
                    <Skeleton h={150} />
                    <Skeleton h={150} />
                  </Stack>
                ) : (
                  <AnimatedList
                    items={[...detalle.cuenta.pedidos].reverse()}
                    getKey={(p) => p.id}
                    renderItem={(p) => (
                      <Box mb="sm">
                        <TarjetaPedido
                          pedido={p}
                          mesa={mesaSeleccionada}
                          rolUsuario="administrador"
                          enviando={acciones.ocupado}
                          alSolicitarCopia={acciones.alSolicitarCopia}
                          alEntregar={(pedidoId) =>
                            acciones.alMarcarEntregado(pedidoId)
                          }
                        />
                      </Box>
                    )}
                  />
                )}
              </AnimatedContent>
            </div>

            <Stack
              component="footer"
              p="md"
              gap="xs"
              style={{ borderTop: "1px solid var(--line)" }}
            >
              <Group justify="space-between">
                <Text fw={600}>
                  {detalle.modo === "detail"
                    ? "Total de la cuenta"
                    : "Esta ronda"}
                </Text>
                <Text fw={700} fz="xl">
                  <Counter
                    value={
                      detalle.modo === "detail"
                        ? mesaSeleccionada.total
                        : totalBorrador
                    }
                    prefix="$"
                  />
                </Text>
              </Group>
              {detalle.modo === "edit" ? (
                <Button
                  disabled={pedido.bloqueado || !lineasBorrador.length}
                  onClick={() => detalle.alCambiarModo("review")}
                >
                  Revisar pedido
                </Button>
              ) : detalle.modo === "review" ? (
                <Button
                  disabled={
                    pedido.bloqueado ||
                    acciones.ocupado ||
                    !lineasBorrador.length
                  }
                  onClick={acciones.alEnviarRonda}
                  leftSection={<Icono nombre="bell" />}
                >
                  {acciones.ocupado ? "Enviando..." : "Enviar a cocina"}
                </Button>
              ) : (
                <>
                  <Button
                    variant={
                      mesaSeleccionada.estado === "por_cobrar"
                        ? "default"
                        : "filled"
                    }
                    onClick={abrirEdicion}
                    leftSection={<Icono nombre="plus" />}
                  >
                    {mesaSeleccionada.cuentaId ? "Nueva ronda" : "Tomar pedido"}
                  </Button>
                  {mesaSeleccionada.estado === "por_cobrar" && (
                    <Button
                      onClick={() => acciones.alAbrirCobro(mesaSeleccionada)}
                      leftSection={<Icono nombre="receipt" />}
                    >
                      Cobrar {pesos(mesaSeleccionada.total)}
                    </Button>
                  )}
                </>
              )}
            </Stack>
          </>
        )}
      </Paper>
    </div>
  );
}
