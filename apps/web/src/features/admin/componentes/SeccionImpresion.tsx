import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Divider,
  Group,
  NumberInput,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LIMITES_CONTRATO,
  validarHostImpresion,
  validarPuertoTcpImpresion,
  type AnchoPapelImpresion,
  type PoliticaDestinoImpresion,
  type ResultadoPruebaImpresionDto,
} from "@mesa-pos/contracts";
import { api, ErrorApi } from "@/api/cliente";
import { manejarErrorNoAutorizado } from "@/features/salon";
import { EstadoImpresoraResumen } from "./EstadoImpresoraResumen";
import { PruebasImpresion } from "./PruebasImpresion";

export function validarFormularioImpresion(datos: {
  nombre: string;
  host: string;
  puerto: number;
  activa: boolean;
  politicaDestino: PoliticaDestinoImpresion;
}): string | null {
  const nombre = datos.nombre.trim();
  if (!nombre || nombre.length > LIMITES_CONTRATO.nombreImpresoraMax) {
    return `El nombre debe tener entre 1 y ${LIMITES_CONTRATO.nombreImpresoraMax} caracteres`;
  }
  const resPuerto = validarPuertoTcpImpresion(datos.puerto);
  if (!resPuerto.ok) return resPuerto.error;

  const host = datos.host.trim();
  if (datos.activa && !host) {
    return "Ingresa la dirección IP antes de activar la impresión";
  }
  if (host) {
    const resHost = validarHostImpresion(host, datos.politicaDestino);
    if (!resHost.ok) return resHost.error;
  }
  return null;
}

export function SeccionImpresion({
  zonaHoraria,
  notificar,
  alSalir,
}: {
  zonaHoraria?: string;
  notificar: (msg: string) => void;
  alSalir: () => void;
}) {
  const qc = useQueryClient();
  const impresionQ = useQuery({
    queryKey: ["admin", "impresion"],
    queryFn: api.impresionAdmin,
    refetchInterval: 5000,
  });

  const data = impresionQ.data;
  const politicaDestino: PoliticaDestinoImpresion =
    data?.politicaDestino ?? "lan";

  const [nombre, setNombre] = useState("Cocina");
  const [host, setHost] = useState("");
  const [puerto, setPuerto] = useState<number | string>(
    LIMITES_CONTRATO.puertoTcpDefecto,
  );
  const [papel, setPapel] = useState<AnchoPapelImpresion>(80);
  const [activa, setActiva] = useState(false);
  const [editado, setEditado] = useState(false);

  const [guardando, setGuardando] = useState(false);
  const [probando, setProbando] = useState<"conexion" | "ticket" | null>(null);
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [errorPrueba, setErrorPrueba] = useState<string | null>(null);
  const [resultadoLocal, setResultadoLocal] =
    useState<ResultadoPruebaImpresionDto | null>(null);

  useEffect(() => {
    if (!data || editado) return;
    if (data.configuracion.configurada) {
      setNombre(data.configuracion.nombre);
      setHost(data.configuracion.host ?? "");
      setPuerto(data.configuracion.puerto);
      setPapel(data.configuracion.papel);
      setActiva(data.configuracion.activa);
    } else {
      setNombre(data.configuracion.nombre);
      setHost("");
      setPuerto(data.configuracion.puerto);
      setPapel(data.configuracion.papel);
      setActiva(false);
    }
  }, [data, editado]);

  const puertoNumero =
    typeof puerto === "number" ? puerto : Number.parseInt(String(puerto), 10);

  const destinoGuardado = data?.configuracion.configurada
    ? data.configuracion.host
    : null;

  const hayCambiosRespectoGuardado = (() => {
    if (!data) return false;
    if (!data.configuracion.configurada) {
      return editado;
    }
    return (
      nombre.trim() !== data.configuracion.nombre ||
      (host.trim() || null) !== data.configuracion.host ||
      puertoNumero !== data.configuracion.puerto ||
      papel !== data.configuracion.papel ||
      activa !== data.configuracion.activa
    );
  })();

  const hayCambiosParaPrueba = (() => {
    if (!data?.configuracion.configurada) return true;
    return (
      host.trim() !== (data.configuracion.host ?? "") ||
      puertoNumero !== data.configuracion.puerto ||
      papel !== data.configuracion.papel
    );
  })();

  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (guardando || probando) return;

    const errorVal = validarFormularioImpresion({
      nombre,
      host,
      puerto: puertoNumero,
      activa,
      politicaDestino,
    });
    if (errorVal) {
      setErrorForm(errorVal);
      return;
    }

    setGuardando(true);
    setErrorForm(null);
    setErrorPrueba(null);
    try {
      const actualizado = await api.actualizarImpresionAdmin({
        nombre: nombre.trim(),
        host: host.trim() || null,
        puerto: puertoNumero,
        papel,
        activa,
      });
      qc.setQueryData(["admin", "impresion"], actualizado);
      setEditado(false);
      notificar("Configuración de impresión guardada");
    } catch (err) {
      if (manejarErrorNoAutorizado(err, alSalir)) return;
      setErrorForm(
        err instanceof ErrorApi
          ? err.message
          : "No se pudo guardar la configuración de impresión",
      );
    } finally {
      setGuardando(false);
    }
  }

  async function ejecutarPrueba(tipo: "conexion" | "ticket") {
    if (guardando || probando) return;
    setProbando(tipo);
    setErrorPrueba(null);
    try {
      const res =
        tipo === "conexion"
          ? await api.probarConexionImpresion()
          : await api.imprimirTicketPrueba();
      setResultadoLocal(res.prueba);
      void qc.invalidateQueries({ queryKey: ["admin", "impresion"] });
    } catch (err) {
      if (manejarErrorNoAutorizado(err, alSalir)) return;
      setErrorPrueba(
        err instanceof ErrorApi
          ? err.message
          : "No se pudo ejecutar la prueba de impresión",
      );
    } finally {
      setProbando(null);
    }
  }

  const ultimaPruebaMostrar =
    resultadoLocal &&
    (!data?.ultimaPrueba ||
      resultadoLocal.creadoEn >= data.ultimaPrueba.creadoEn)
      ? resultadoLocal
      : (data?.ultimaPrueba ?? null);

  return (
    <Paper p="lg" withBorder maw={600}>
      <Stack gap="md">
        <div>
          <Title order={2} size="h3">
            Impresión
          </Title>
          <Text c="dimmed" size="sm">
            Configura la impresora térmica ESC/POS de cocina por TCP sin
            reiniciar el servicio.
          </Text>
        </div>

        {impresionQ.isError ? (
          <Alert color="red" variant="light" role="alert">
            <Stack gap="xs">
              <Text size="sm">No se pudo cargar el estado de impresión.</Text>
              <Button
                size="xs"
                variant="light"
                color="red"
                onClick={() => void impresionQ.refetch()}
              >
                Reintentar
              </Button>
            </Stack>
          </Alert>
        ) : null}

        {data ? (
          <>
            <EstadoImpresoraResumen data={data} zonaHoraria={zonaHoraria} />

            <form onSubmit={(e) => void guardar(e)} noValidate>
              <Stack gap="sm">
                <TextInput
                  id="cfg-imp-nombre"
                  name="nombreImpresora"
                  label="Nombre de la impresora"
                  maxLength={LIMITES_CONTRATO.nombreImpresoraMax}
                  value={nombre}
                  onChange={(e) => {
                    setEditado(true);
                    setErrorForm(null);
                    setNombre(e.currentTarget.value);
                  }}
                  disabled={guardando || Boolean(probando)}
                  required
                  withAsterisk={false}
                />

                <Group grow align="flex-start" wrap="wrap">
                  <TextInput
                    id="cfg-imp-host"
                    name="hostImpresora"
                    label="Dirección IP LAN"
                    placeholder={
                      politicaDestino === "solo_loopback"
                        ? "127.0.0.1"
                        : "192.168.1.50"
                    }
                    description={
                      politicaDestino === "solo_loopback"
                        ? "Modo desarrollo aislado: solo 127.0.0.1."
                        : "IPv4 privada de red local (10.x, 172.16-31.x o 192.168.x)."
                    }
                    value={host}
                    onChange={(e) => {
                      setEditado(true);
                      setErrorForm(null);
                      setHost(e.currentTarget.value);
                    }}
                    disabled={guardando || Boolean(probando)}
                  />

                  <NumberInput
                    id="cfg-imp-puerto"
                    name="puertoImpresora"
                    label="Puerto TCP"
                    description="Por defecto 9100."
                    min={LIMITES_CONTRATO.puertoTcpMin}
                    max={LIMITES_CONTRATO.puertoTcpMax}
                    allowDecimal={false}
                    allowNegative={false}
                    clampBehavior="none"
                    value={puerto}
                    onChange={(valor) => {
                      setEditado(true);
                      setErrorForm(null);
                      setPuerto(valor);
                    }}
                    disabled={guardando || Boolean(probando)}
                  />
                </Group>

                <div>
                  <Text size="sm" fw={500} mb={4}>
                    Ancho de papel
                  </Text>
                  <SegmentedControl
                    fullWidth
                    value={String(papel)}
                    onChange={(val) => {
                      setEditado(true);
                      setErrorForm(null);
                      setPapel(val === "58" ? 58 : 80);
                    }}
                    disabled={guardando || Boolean(probando)}
                    data={[
                      { label: "80 mm", value: "80" },
                      { label: "58 mm", value: "58" },
                    ]}
                  />
                </div>

                <Switch
                  id="cfg-imp-activa"
                  label="Activar impresión de comandas"
                  description="Si está desactivada, los pedidos siguen funcionando y las comandas quedan en espera."
                  checked={activa}
                  onChange={(e) => {
                    setEditado(true);
                    setErrorForm(null);
                    setActiva(e.currentTarget.checked);
                  }}
                  disabled={guardando || Boolean(probando)}
                />

                {errorForm ? (
                  <Alert color="red" variant="light" role="alert">
                    {errorForm}
                  </Alert>
                ) : null}

                <Button
                  type="submit"
                  loading={guardando}
                  disabled={
                    guardando ||
                    Boolean(probando) ||
                    !hayCambiosRespectoGuardado
                  }
                >
                  {guardando ? "Guardando..." : "Guardar configuración"}
                </Button>
              </Stack>
            </form>

            <Divider />

            <PruebasImpresion
              guardando={guardando}
              probando={probando}
              host={host}
              destinoGuardado={destinoGuardado}
              hayCambiosParaPrueba={hayCambiosParaPrueba}
              errorPrueba={errorPrueba}
              ultimaPrueba={ultimaPruebaMostrar}
              zonaHoraria={zonaHoraria}
              alProbar={(tipo) => void ejecutarPrueba(tipo)}
            />
          </>
        ) : null}
      </Stack>
    </Paper>
  );
}
