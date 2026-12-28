import { Alert, Button, Group, Text } from "@mantine/core";
import { Modal } from "../../shared/componentes";
import { numMesa } from "../../shared/lib/formato";
import type { ModalCopiaEstado } from "../constantes";

export function ModalCopia({
  estado,
  ocupado,
  error,
  alCerrar,
  alConfirmar,
}: {
  estado: ModalCopiaEstado;
  ocupado: boolean;
  error: string | null;
  alCerrar: () => void;
  alConfirmar: () => void;
}) {
  const esAnulacion = Boolean(estado?.anulacionTipo);
  const esVerificar = estado?.accion === "verificar" && esAnulacion;
  return (
    <Modal
      abierto={estado !== null}
      titulo={
        estado
          ? esVerificar
            ? `Anulación verificada · Pedido #${estado.numero}`
            : esAnulacion
              ? `Emitir copia de anulación · Pedido #${estado.numero}`
              : `Emitir copia · Pedido #${estado.numero}`
          : "Emitir copia"
      }
      alCerrar={alCerrar}
    >
      {estado ? (
        <>
          <Text c="dimmed" size="sm">
            {esVerificar ? (
              <>
                Confirma solo si ya verificaste en cocina que la anulación de la
                Mesa {numMesa(estado.mesaNumero)} fue recibida. No se imprimirá
                una copia y la alerta se cerrará.
              </>
            ) : (
              <>
                Verifica primero el papel en cocina para la Mesa{" "}
                {numMesa(estado.mesaNumero)}.{" "}
                {esAnulacion
                  ? "La nueva comanda de anulación saldrá marcada como COPIA y no modifica la cuenta."
                  : "La nueva comanda saldrá marcada como COPIA y no modifica el total de la cuenta."}
              </>
            )}
          </Text>
          {error ? <Alert color="red">{error}</Alert> : null}
          <Group grow mt="md">
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={alCerrar}
            >
              Cancelar
            </Button>
            <Button type="button" disabled={ocupado} onClick={alConfirmar}>
              {ocupado
                ? esVerificar
                  ? "Confirmando..."
                  : "Enviando..."
                : esVerificar
                  ? "Marcar verificada"
                  : "Confirmar copia"}
            </Button>
          </Group>
        </>
      ) : null}
    </Modal>
  );
}
