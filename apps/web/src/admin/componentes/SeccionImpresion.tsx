import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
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
  type RespuestaEstadoImpresionAdmin,
  type ResultadoPruebaImpresionDto,
} from "@mesa-pos/contracts";
import { api, ErrorApi } from "../../api/cliente";
import { manejarErrorNoAutorizado } from "../../features/salon";

function formatearFechaHora(iso: string | null, zonaHoraria?: string): string {
  if (!iso) return "Sin comunicación registrada";
  try {
    return new Date(iso).toLocaleString("es-CL", {
      timeZone: zonaHoraria || "America/Santiago",
      dateStyle: "short",
      timeStyle: "medium",
      hour12: false,
    });
  } catch {
    return new Date(iso).toLocaleString("es-CL", {
      dateStyle: "short",
      timeStyle: "medium",
      hour12: false,
    });
  }
}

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

function obtenerEstadoVisualImpresora(data: RespuestaEstadoImpresionAdmin): {
  color: string;
  etiqueta: string;
} {
  const { configuracion, ultimaPrueba } = data;
  if (configuracion.configurada) {
    if (!configuracion.activa) {
      return { color: "gray", etiqueta: "Desactivada" };
    }
    if (
      ultimaPrueba &&
      ultimaPrueba.host === configuracion.host &&
      ultimaPrueba.puerto === configuracion.puerto
    ) {
      if (ultimaPrueba.estado === "completada") {
        return { color: "green", etiqueta: "Disponible" };
      }
      if (ultimaPrueba.estado === "fallida") {
        return { color: "red", etiqueta: "Con error" };
      }
      if (ultimaPrueba.estado === "expirada") {
        return { color: "yellow", etiqueta: "Sin verificar" };
      }
    }
    return { color: "blue", etiqueta: "Activada (sin probar)" };
  }
  return { color: "gray", etiqueta: "Sin configurar" };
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

  const estadoImpresora = data ? obtenerEstadoVisualImpresora(data) : null;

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
            <Paper p="sm" withBorder bg="var(--mantine-color-default-hover)">
              <Stack gap="xs">
                <Group justify="space-between" wrap="wrap" gap="xs">
                  <Text size="sm" fw={500}>
                    Conector de impresión
                  </Text>
                  <Badge
                    color={
                      data.conector.conectado
                        ? "green"
                        : data.conector.ultimaComunicacionEn
                          ? "red"
                          : "gray"
                    }
                    variant="light"
                  >
                    {data.conector.conectado
                      ? "Conectado"
                      : data.conector.ultimaComunicacionEn
                        ? "Desconectado"
                        : "Sin comunicación"}
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed">
                  Última comunicación:{" "}
                  {formatearFechaHora(
                    data.conector.ultimaComunicacionEn,
                    zonaHoraria,
                  )}
                </Text>

                <Divider />

                <Group justify="space-between" wrap="wrap" gap="xs">
                  <Text size="sm" fw={500}>
                    Impresora de cocina
                  </Text>
                  {estadoImpresora ? (
                    <Badge color={estadoImpresora.color} variant="light">
                      {estadoImpresora.etiqueta}
                    </Badge>
                  ) : null}
                </Group>
                <Text size="xs" c="dimmed">
                  {data.configuracion.configurada
                    ? data.configuracion.host
                      ? `${data.configuracion.nombre} · ${data.configuracion.host}:${data.configuracion.puerto} (${data.configuracion.papel} mm)`
                      : `${data.configuracion.nombre} · Sin IP configurada`
                    : "Aún no configurada desde administración"}
                </Text>
              </Stack>
            </Paper>

            {data.configuracion.configurada &&
            !data.configuracion.activa &&
            data.pendientesEnCola > 0 ? (
              <Alert color="yellow" variant="light">
                {data.pendientesEnCola === 1
                  ? "Hay 1 comanda pendiente en cola."
                  : `Hay ${data.pendientesEnCola} comandas pendientes en cola.`}{" "}
                Se imprimirán cuando vuelvas a activar la impresión.
              </Alert>
            ) : null}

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

            <Stack gap="xs">
              <Group grow wrap="wrap">
                <Button
                  type="button"
                  variant="default"
                  loading={probando === "conexion"}
                  disabled={
                    guardando ||
                    Boolean(probando) ||
                    !destinoGuardado ||
                    hayCambiosParaPrueba
                  }
                  onClick={() => void ejecutarPrueba("conexion")}
                >
                  {probando === "conexion"
                    ? "Probando conexión..."
                    : "Probar conexión"}
                </Button>

                <Button
                  type="button"
                  variant="light"
                  loading={probando === "ticket"}
                  disabled={
                    guardando ||
                    Boolean(probando) ||
                    !destinoGuardado ||
                    hayCambiosParaPrueba
                  }
                  onClick={() => void ejecutarPrueba("ticket")}
                >
                  {probando === "ticket"
                    ? "Imprimiendo prueba..."
                    : "Imprimir ticket de prueba"}
                </Button>
              </Group>

              {hayCambiosParaPrueba && host.trim() ? (
                <Text size="xs" c="dimmed">
                  Guarda los cambios antes de probar la impresora.
                </Text>
              ) : !destinoGuardado ? (
                <Text size="xs" c="dimmed">
                  Configura y guarda una dirección IP para habilitar las
                  pruebas.
                </Text>
              ) : null}

              {errorPrueba ? (
                <Alert color="red" variant="light" role="alert">
                  {errorPrueba}
                </Alert>
              ) : null}

              {ultimaPruebaMostrar &&
              (ultimaPruebaMostrar.estado === "completada" ||
                ultimaPruebaMostrar.estado === "fallida" ||
                ultimaPruebaMostrar.estado === "expirada") ? (
                <Alert
                  color={ultimaPruebaMostrar.ok ? "green" : "red"}
                  variant="light"
                  role={ultimaPruebaMostrar.ok ? "status" : "alert"}
                >
                  <Stack gap={2}>
                    <Text size="sm" fw={600}>
                      {ultimaPruebaMostrar.tipo === "conexion"
                        ? "Prueba de conexión"
                        : "Ticket de prueba"}{" "}
                      ·{" "}
                      {ultimaPruebaMostrar.ok
                        ? "Correcto"
                        : ultimaPruebaMostrar.estado === "expirada"
                          ? "Sin respuesta"
                          : "Error"}
                    </Text>
                    <Text size="sm">
                      {ultimaPruebaMostrar.mensaje ||
                        (ultimaPruebaMostrar.ok
                          ? "Operación completada"
                          : "La prueba falló")}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {ultimaPruebaMostrar.host}:{ultimaPruebaMostrar.puerto} ·{" "}
                      {formatearFechaHora(
                        ultimaPruebaMostrar.resueltoEn ??
                          ultimaPruebaMostrar.creadoEn,
                        zonaHoraria,
                      )}
                    </Text>
                  </Stack>
                </Alert>
              ) : null}
            </Stack>
          </>
        ) : null}
      </Stack>
    </Paper>
  );
}
