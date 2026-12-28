import {
  Alert,
  Box,
  Button,
  Group,
  Paper,
  Skeleton,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from "@mantine/core";
import type { Producto } from "@/api/cliente";
import type { EstadoPedido } from "@/features/pedidos";
import {
  AnimatedContent,
  AnimatedList,
  Counter,
  Icono,
} from "@/shared/componentes";
import { etiquetaMesa, horaLocal, numMesa, pesos } from "@/shared/lib/formato";
import type {
  AccionesSalonEscritorio,
  DetalleMesaEscritorio,
} from "../SalonEscritorio";
import { CambiosPedido } from "./CambiosPedido";
import { EditorPedido } from "./EditorPedido";
import { RevisorPedido } from "./RevisorPedido";
import { TarjetaPedido } from "./TarjetaPedido";

export function PanelDetalleEscritorio({
  detalle,
  pedido,
  productosFiltrados,
  busqueda,
  alBuscar,
  acciones,
  alAbrirEdicion,
}: {
  detalle: DetalleMesaEscritorio;
  pedido: EstadoPedido;
  productosFiltrados: readonly Producto[];
  busqueda: string;
  alBuscar: (valor: string) => void;
  acciones: AccionesSalonEscritorio;
  alAbrirEdicion: () => void;
}) {
  const {
    borrador,
    cambiarCantidad,
    cambiarNota,
    lineasBorrador,
    totalBorrador,
  } = pedido;
  const mesaSeleccionada = detalle.mesa;

  return (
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
                ? etiquetaMesa(mesaSeleccionada.numero, mesaSeleccionada.nombre)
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
                  alBuscar={alBuscar}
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
                  pedido.bloqueado || acciones.ocupado || !lineasBorrador.length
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
                  onClick={alAbrirEdicion}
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
  );
}
