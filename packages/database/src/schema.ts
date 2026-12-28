import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const rolUsuarioEnum = pgEnum("rol_usuario", [
  "mesero",
  "administrador",
]);

export const estadoPedidoEnum = pgEnum("estado_pedido", [
  "pendiente",
  "entregado",
  "anulado",
]);

export const medioPagoEnum = pgEnum("medio_pago", [
  "efectivo",
  "debito",
  "transferencia",
]);

export const estadoComandaEnum = pgEnum("estado_comanda", [
  "pendiente",
  "reservada",
  "impresa",
  "incierta",
  "cancelada",
]);

export const tipoPruebaImpresionEnum = pgEnum("tipo_prueba_impresion", [
  "conexion",
  "ticket",
]);

export const estadoPruebaImpresionEnum = pgEnum("estado_prueba_impresion", [
  "pendiente",
  "en_proceso",
  "completada",
  "fallida",
  "expirada",
]);

export const usuarios = pgTable(
  "usuarios",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nombre: text("nombre").notNull(),
    rol: rolUsuarioEnum("rol").notNull(),
    usuario: text("usuario").unique(),
    credencialHash: text("credencial_hash").notNull(),
    pinIndice: text("pin_indice"),
    activo: boolean("activo").notNull().default(true),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("usuarios_pin_indice_unico")
      .on(t.pinIndice)
      .where(sql`${t.pinIndice} IS NOT NULL`),
    check(
      "usuarios_admin_requiere_usuario",
      sql`${t.rol} = 'mesero' OR ${t.usuario} IS NOT NULL`,
    ),
  ],
);

export const sesiones = pgTable(
  "sesiones",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    usuarioId: uuid("usuario_id")
      .notNull()
      .references(() => usuarios.id),
    tokenHash: text("token_hash").notNull().unique(),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiraEn: timestamp("expira_en", { withTimezone: true }).notNull(),
    revocadaEn: timestamp("revocada_en", { withTimezone: true }),
  },
  (t) => [index("sesiones_usuario_idx").on(t.usuarioId)],
);

export const mesas = pgTable(
  "mesas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    numero: integer("numero").notNull().unique(),
    nombre: text("nombre"),
    activa: boolean("activa").notNull().default(true),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [check("mesas_numero_positivo", sql`${t.numero} > 0`)],
);

export const productos = pgTable(
  "productos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    nombre: text("nombre").notNull(),
    precio: integer("precio").notNull(),
    activo: boolean("activo").notNull().default(true),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [check("productos_precio_positivo", sql`${t.precio} > 0`)],
);

export const cuentas = pgTable(
  "cuentas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    mesaId: uuid("mesa_id")
      .notNull()
      .references(() => mesas.id),
    version: integer("version").notNull().default(0),
    abierta: boolean("abierta").notNull().default(true),
    abiertaEn: timestamp("abierta_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    cerradaEn: timestamp("cerrada_en", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("cuentas_una_abierta_por_mesa")
      .on(t.mesaId)
      .where(sql`${t.abierta} = true`),
    check("cuentas_version_no_negativa", sql`${t.version} >= 0`),
    check(
      "cuentas_estado_cierre",
      sql`(${t.abierta} = true AND ${t.cerradaEn} IS NULL) OR (${t.abierta} = false AND ${t.cerradaEn} IS NOT NULL)`,
    ),
  ],
);

export const pedidos = pgTable(
  "pedidos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cuentaId: uuid("cuenta_id")
      .notNull()
      .references(() => cuentas.id),
    numero: integer("numero").notNull(),
    enviadoPor: uuid("enviado_por")
      .notNull()
      .references(() => usuarios.id),
    enviadoEn: timestamp("enviado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    estado: estadoPedidoEnum("estado").notNull().default("pendiente"),
    resueltoPor: uuid("resuelto_por").references(() => usuarios.id),
    resueltoEn: timestamp("resuelto_en", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("pedidos_numero_por_cuenta").on(t.cuentaId, t.numero),
    check("pedidos_numero_positivo", sql`${t.numero} > 0`),
    check(
      "pedidos_resolucion_consistente",
      sql`(${t.estado} = 'pendiente' AND ${t.resueltoPor} IS NULL AND ${t.resueltoEn} IS NULL) OR (${t.estado} <> 'pendiente' AND ${t.resueltoPor} IS NOT NULL AND ${t.resueltoEn} IS NOT NULL)`,
    ),
  ],
);

export const detallePedido = pgTable(
  "detalle_pedido",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedidos.id),
    productoId: uuid("producto_id")
      .notNull()
      .references(() => productos.id),
    nombreProducto: text("nombre_producto").notNull(),
    precioUnitario: integer("precio_unitario").notNull(),
    cantidad: integer("cantidad").notNull(),
    nota: text("nota"),
  },
  (t) => [
    index("detalle_pedido_pedido_idx").on(t.pedidoId),
    check("detalle_precio_positivo", sql`${t.precioUnitario} > 0`),
    check("detalle_cantidad_positiva", sql`${t.cantidad} > 0`),
  ],
);

export const pagos = pgTable(
  "pagos",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    cuentaId: uuid("cuenta_id")
      .notNull()
      .unique()
      .references(() => cuentas.id),
    mesaNumero: integer("mesa_numero").notNull(),
    medio: medioPagoEnum("medio").notNull(),
    importe: integer("importe").notNull(),
    cobradoPor: uuid("cobrado_por")
      .notNull()
      .references(() => usuarios.id),
    cobradoEn: timestamp("cobrado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("pagos_cobrado_en_idx").on(t.cobradoEn),
    check("pagos_importe_positivo", sql`${t.importe} > 0`),
    check("pagos_mesa_positiva", sql`${t.mesaNumero} > 0`),
  ],
);

export const comandas = pgTable(
  "comandas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    pedidoId: uuid("pedido_id")
      .notNull()
      .references(() => pedidos.id),
    anulacion: jsonb("anulacion").$type<{
      tipo: "total" | "parcial";
      autor: string;
      lineas: {
        lineaId: string;
        productoId: string;
        nombre: string;
        precio: number;
        cantidad: number;
        nota: string | null;
      }[];
    }>(),
    esperaOriginal: boolean("espera_original").notNull().default(false),
    estado: estadoComandaEnum("estado").notNull().default("pendiente"),
    esCopia: boolean("es_copia").notNull().default(false),
    intentos: integer("intentos").notNull().default(0),
    reservadaHasta: timestamp("reservada_hasta", { withTimezone: true }),
    ultimoError: text("ultimo_error"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("comanda_original_por_pedido")
      .on(t.pedidoId)
      .where(sql`${t.anulacion} is null`),
    index("comandas_cola_idx").on(t.estado, t.creadoEn),
    check("comandas_intentos_no_negativos", sql`${t.intentos} >= 0`),
  ],
);

export const configuracion = pgTable(
  "configuracion",
  {
    id: integer("id").primaryKey(),
    nombreRestaurante: text("nombre_restaurante")
      .notNull()
      .default("Restaurante"),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [check("configuracion_unica", sql`${t.id} = 1`)],
);

export const operaciones = pgTable(
  "operaciones",
  {
    actorId: uuid("actor_id")
      .notNull()
      .references(() => usuarios.id),
    clave: text("clave").notNull(),
    huella: text("huella").notNull(),
    estadoHttp: integer("estado_http").notNull(),
    respuesta: jsonb("respuesta").notNull(),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.actorId, t.clave] })],
);

export const intentosAcceso = pgTable(
  "intentos_acceso",
  {
    clave: text("clave").primaryKey(),
    fallos: integer("fallos").notNull().default(0),
    bloqueadoHasta: timestamp("bloqueado_hasta", { withTimezone: true }),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("intentos_acceso_actualizado_idx").on(t.actualizadoEn),
    check("intentos_acceso_fallos_no_negativos", sql`${t.fallos} >= 0`),
  ],
);

export const configuracionImpresion = pgTable(
  "configuracion_impresion",
  {
    id: integer("id").primaryKey(),
    nombre: text("nombre").notNull().default("Cocina"),
    host: text("host"),
    puerto: integer("puerto").notNull().default(9100),
    papel: integer("papel").notNull().default(80),
    activa: boolean("activa").notNull().default(false),
    actualizadoEn: timestamp("actualizado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check("configuracion_impresion_unica", sql`${t.id} = 1`),
    check(
      "configuracion_impresion_puerto_valido",
      sql`${t.puerto} >= 1 AND ${t.puerto} <= 65535`,
    ),
    check("configuracion_impresion_papel_valido", sql`${t.papel} IN (58, 80)`),
    check(
      "configuracion_impresion_activa_requiere_host",
      sql`${t.activa} = false OR ${t.host} IS NOT NULL`,
    ),
  ],
);

export const estadoConectorImpresion = pgTable(
  "estado_conector_impresion",
  {
    id: integer("id").primaryKey(),
    ultimaComunicacionEn: timestamp("ultima_comunicacion_en", {
      withTimezone: true,
    }).notNull(),
  },
  (t) => [check("estado_conector_impresion_unico", sql`${t.id} = 1`)],
);

export const pruebasImpresion = pgTable(
  "pruebas_impresion",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tipo: tipoPruebaImpresionEnum("tipo").notNull(),
    estado: estadoPruebaImpresionEnum("estado").notNull().default("pendiente"),
    host: text("host").notNull(),
    puerto: integer("puerto").notNull(),
    papel: integer("papel").notNull(),
    nombreImpresora: text("nombre_impresora").notNull(),
    mensaje: text("mensaje"),
    creadoEn: timestamp("creado_en", { withTimezone: true })
      .notNull()
      .defaultNow(),
    expiraEn: timestamp("expira_en", { withTimezone: true }).notNull(),
    resueltoEn: timestamp("resuelto_en", { withTimezone: true }),
  },
  (t) => [
    index("pruebas_impresion_estado_creado_idx").on(t.estado, t.creadoEn),
    check(
      "pruebas_impresion_puerto_valido",
      sql`${t.puerto} >= 1 AND ${t.puerto} <= 65535`,
    ),
    check("pruebas_impresion_papel_valido", sql`${t.papel} IN (58, 80)`),
  ],
);
