import { timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { ConfigApp } from "../config";
import {
  leerCookieSesion,
  obtenerUsuarioDeSesion,
  type UsuarioSesion,
} from "../modulos/auth";
import { ErrorApi } from "./errores";

const METODOS_ESCRITURA = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const MAX_LONGITUD_IP = 64;

function normalizarIpValida(valor: string | null | undefined): string | null {
  const limpio = valor?.trim();
  if (!limpio || limpio.length > MAX_LONGITUD_IP) return null;
  return isIP(limpio) !== 0 ? limpio : null;
}

export function ipCliente(
  request: Request,
  opciones: {
    confiarEnProxy?: boolean;
    ipConexion?: string | null;
  } = {},
): string {
  if (opciones.confiarEnProxy) {
    const xff = request.headers.get("x-forwarded-for");
    if (xff) {
      const partes = xff
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      const ultima = normalizarIpValida(partes[partes.length - 1]);
      if (ultima) return ultima;
    }
  }
  return normalizarIpValida(opciones.ipConexion) || "local";
}

export function verificarOrigen(
  request: Request,
  permitidos: ReadonlySet<string>,
): void {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    throw new ErrorApi(403, "Origen no permitido", "ORIGEN_INVALIDO");
  }
  const origin = request.headers.get("origin");
  if (!origin) return;
  if (permitidos.has(origin)) return;
  try {
    const reqHost = request.headers.get("host") || new URL(request.url).host;
    if (new URL(origin).host === reqHost) return;
  } catch {
    // Origin inválido.
  }
  throw new ErrorApi(403, "Origen no permitido", "ORIGEN_INVALIDO");
}

export function verificarOrigenEscritura(
  request: Request,
  permitidos: ReadonlySet<string>,
): void {
  if (!METODOS_ESCRITURA.has(request.method)) return;
  verificarOrigen(request, permitidos);
}

export type GuardiasSeguridad = ReturnType<typeof crearGuardiasSeguridad>;

export function crearGuardiasSeguridad(config: ConfigApp) {
  // Admite HTTP privado y HTTPS detrás de proxy (Caddy / Cloudflare Tunnel / Tailscale Serve).
  function cookieSegura(request: Request): boolean {
    const proto = request.headers
      .get("x-forwarded-proto")
      ?.split(",")[0]
      ?.trim()
      .toLowerCase();
    return (
      config.exigirCookieSegura ||
      request.url.startsWith("https://") ||
      proto === "https" ||
      request.headers.get("origin")?.startsWith("https://") === true
    );
  }

  async function requerirUsuario(request: Request): Promise<UsuarioSesion> {
    const token = leerCookieSesion(request.headers.get("cookie"));
    if (!token) {
      throw new ErrorApi(401, "Sesión requerida", "NO_AUTENTICADO");
    }
    const usuario = await obtenerUsuarioDeSesion(
      config.db,
      token,
      config.ahora(),
    );
    if (!usuario) {
      throw new ErrorApi(401, "Sesión inválida o expirada", "NO_AUTENTICADO");
    }
    return usuario;
  }

  async function requerirRol(
    request: Request,
    rol: UsuarioSesion["rol"],
  ): Promise<UsuarioSesion> {
    const usuario = await requerirUsuario(request);
    if (usuario.rol !== rol) {
      throw new ErrorApi(
        403,
        "Sin permisos para esta operación",
        "SIN_PERMISO",
      );
    }
    return usuario;
  }

  function requerirConector(request: Request): void {
    if (!config.hashTokenImpresion) {
      throw new ErrorApi(
        503,
        "Servicio de impresión no configurado",
        "IMPRESION_NO_CONFIGURADA",
      );
    }
    const auth = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (!match?.[1]) {
      throw new ErrorApi(
        401,
        "Credencial de impresión requerida",
        "NO_AUTENTICADO",
      );
    }
    const recibido = new Bun.CryptoHasher("sha256")
      .update(match[1].trim())
      .digest();
    if (!timingSafeEqual(recibido, config.hashTokenImpresion)) {
      throw new ErrorApi(
        401,
        "Credencial de impresión inválida",
        "NO_AUTENTICADO",
      );
    }
  }

  return {
    cookieSegura,
    requerirUsuario,
    requerirRol,
    requerirConector,
  };
}
