import { Alert, Button, Group, Radio, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import { Modal } from "../../../shared/componentes";
import {
  etiquetaMesa,
  MEDIOS_PAGO,
  pesos,
  type MedioPago,
} from "../../../shared/lib/formato";

export function ModalCobro({
  abierto,
  bloqueado,
  mesaNumero,
  mesaNombre,
  total,
  cargando,
  error,
  alCerrar,
  alConfirmar,
}: {
  abierto: boolean;
  bloqueado: boolean;
  mesaNumero: number;
  mesaNombre?: string | null;
  total: number;
  cargando: boolean;
  error: string | null;
  alCerrar: () => void;
  alConfirmar: (medio: MedioPago) => void;
}) {
  const [medio, setMedio] = useState<MedioPago | null>(null);

  useEffect(() => {
    if (!abierto || bloqueado) setMedio(null);
  }, [abierto, bloqueado]);

  return (
    <Modal
      abierto={abierto}
      titulo={`Cobrar ${etiquetaMesa(mesaNumero, mesaNombre)}`}
      alCerrar={alCerrar}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (medio && !cargando && !bloqueado) alConfirmar(medio);
        }}
      >
        <Stack>
          <Group justify="space-between" gap="xs">
            <Text fw={600}>Total del consumo</Text>
            <Text
              fz="clamp(20px, 6vw, 26px)"
              ml="auto"
              style={{ overflowWrap: "anywhere" }}
              fw={700}
            >
              {pesos(total)}
            </Text>
          </Group>
          {bloqueado && (
            <Alert color="red" role="alert">
              La cuenta cambió. Cierra el cobro y vuelve a revisar la mesa.
            </Alert>
          )}
          <Radio.Group
            name="medio"
            label="Medio de pago"
            value={medio ?? ""}
            onChange={(valor) => setMedio(valor as MedioPago)}
          >
            <Stack gap="xs" mt="xs">
              {MEDIOS_PAGO.map(({ valor, etiqueta }) => (
                <Radio
                  key={valor}
                  value={valor}
                  label={etiqueta}
                  size="md"
                  disabled={cargando || bloqueado}
                  styles={{
                    labelWrapper: { flex: 1, minWidth: 0 },
                    label: {
                      paddingBlock: 14,
                      overflowWrap: "anywhere",
                      fontWeight: medio === valor ? 700 : 500,
                    },
                    body: {
                      alignItems: "center",
                      paddingInline: 14,
                      borderRadius: "var(--mantine-radius-md)",
                      border: "1px solid",
                      borderColor:
                        medio === valor ? "var(--ink)" : "var(--line)",
                      background:
                        medio === valor
                          ? "var(--mantine-color-navy-0)"
                          : undefined,
                    },
                  }}
                />
              ))}
            </Stack>
          </Radio.Group>
          {error && <Alert color="red">{error}</Alert>}
          <Button
            type="submit"
            h="auto"
            py="xs"
            px="xs"
            styles={{
              label: {
                height: "auto",
                lineHeight: 1.3,
                overflowWrap: "anywhere",
              },
            }}
            fullWidth
            disabled={!medio || cargando || bloqueado}
          >
            {cargando
              ? "Registrando pago..."
              : `Confirmar pago ${pesos(total)}`}
          </Button>
        </Stack>
      </form>
    </Modal>
  );
}
