import { Button, Group, Paper } from "@mantine/core";
import type { MesaSalon } from "../../../api/cliente";
import { Counter, Icono } from "../../../shared/componentes";
import type { PantallaMovil } from "../useNavegacionSalonMovil";

export type ResumenBorradorPie = {
  unidades: number;
  total: number;
  cantidadLineas: number;
  bloqueado: boolean;
};

export function PieAccionesMovil({
  pantalla,
  mesaActiva,
  puedeCobrar,
  borrador,
  enviando,
  alNuevaRonda,
  alCobrar,
  alRevisar,
  alEnviar,
}: {
  pantalla: PantallaMovil;
  mesaActiva: MesaSalon | null;
  puedeCobrar: boolean;
  borrador: ResumenBorradorPie;
  enviando: boolean;
  alNuevaRonda: (mesa: MesaSalon) => void;
  alCobrar: (mesa: MesaSalon) => void;
  alRevisar: () => void;
  alEnviar: () => void;
}) {
  return (
    <Paper component="footer" radius={0} className="mesero-pie">
      {pantalla === "table" && mesaActiva && (
        <Group grow wrap="nowrap" gap="xs">
          <Button
            variant={puedeCobrar ? "outline" : "filled"}
            fz="clamp(14px, 4.35vw, 16px)"
            h={52}
            px="xs"
            leftSection={<Icono nombre="plus" />}
            onClick={() => alNuevaRonda(mesaActiva)}
          >
            {borrador.unidades > 0 ? "Continuar pedido" : "Nueva ronda"}
          </Button>
          {puedeCobrar && (
            <Button
              h={52}
              fz="clamp(14px, 4.35vw, 16px)"
              px="xs"
              onClick={() => alCobrar(mesaActiva)}
              leftSection={<Icono nombre="receipt" />}
            >
              Cobrar
            </Button>
          )}
        </Group>
      )}
      {pantalla === "edit" && (
        <Button
          h={52}
          fullWidth
          justify="space-between"
          disabled={borrador.bloqueado || borrador.unidades === 0}
          onClick={alRevisar}
          rightSection={<Counter value={borrador.total} prefix="$" />}
        >
          Revisar pedido{borrador.unidades ? ` (${borrador.unidades})` : ""}
        </Button>
      )}
      {pantalla === "review" && (
        <Button
          fullWidth
          h={52}
          disabled={
            borrador.bloqueado || enviando || borrador.cantidadLineas === 0
          }
          onClick={alEnviar}
          leftSection={<Icono nombre="bell" />}
        >
          {enviando ? "Enviando..." : "Enviar a cocina"}
        </Button>
      )}
    </Paper>
  );
}
