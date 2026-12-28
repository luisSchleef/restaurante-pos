import type { EventoTiempoReal, MensajeTiempoReal } from "@mesa-pos/contracts";

export type { EventoTiempoReal };

type ClienteWs = {
  enviar: (msg: string) => void;
  cerrar: () => void;
  usuarioId: string;
};

export type HubTiempoReal = ReturnType<typeof crearHubTiempoReal>;

export function crearHubTiempoReal() {
  const clientes = new Map<string, ClienteWs>();
  let versionGlobal = 0;
  const ultimaRevocacionPorUsuario = new Map<string, number>();

  function fueRevocadoDesde(usuarioId: string, versionInicio: number): boolean {
    return (ultimaRevocacionPorUsuario.get(usuarioId) ?? 0) > versionInicio;
  }

  return {
    versionRevocacion(): number {
      return versionGlobal;
    },
    fueRevocadoDesde,
    registrar(id: string, cliente: ClienteWs, versionInicio?: number): boolean {
      if (
        versionInicio !== undefined &&
        fueRevocadoDesde(cliente.usuarioId, versionInicio)
      ) {
        return false;
      }
      clientes.set(id, cliente);
      return true;
    },
    eliminar(id: string) {
      clientes.delete(id);
    },
    notificar(tipo: EventoTiempoReal) {
      const mensaje: MensajeTiempoReal = { tipo };
      const payload = JSON.stringify(mensaje);
      for (const cliente of clientes.values()) {
        try {
          cliente.enviar(payload);
        } catch {}
      }
    },
    desconectarUsuario(usuarioId: string) {
      versionGlobal += 1;
      ultimaRevocacionPorUsuario.set(usuarioId, versionGlobal);
      for (const [id, cliente] of clientes) {
        if (cliente.usuarioId === usuarioId) {
          clientes.delete(id);
          try {
            cliente.cerrar();
          } catch {}
        }
      }
    },
  };
}
