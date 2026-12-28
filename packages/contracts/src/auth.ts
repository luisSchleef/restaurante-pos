export const ROLES_USUARIO = ["mesero", "administrador"] as const;
export type RolUsuario = (typeof ROLES_USUARIO)[number];

export type Usuario = {
  id: string;
  nombre: string;
  rol: RolUsuario;
};

export type SolicitudLoginPin = {
  pin: string;
};

export type SolicitudLoginAdmin = {
  usuario: string;
  clave: string;
};

export type RespuestaAuth = {
  usuario: Usuario;
};

export type RespuestaSalir = {
  ok: true;
};
