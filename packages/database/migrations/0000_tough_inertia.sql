CREATE TYPE "public"."estado_comanda" AS ENUM('pendiente', 'reservada', 'impresa', 'incierta', 'cancelada');--> statement-breakpoint
CREATE TYPE "public"."estado_pedido" AS ENUM('pendiente', 'entregado', 'anulado');--> statement-breakpoint
CREATE TYPE "public"."medio_pago" AS ENUM('efectivo', 'debito', 'transferencia');--> statement-breakpoint
CREATE TYPE "public"."rol_usuario" AS ENUM('mesero', 'administrador');--> statement-breakpoint
CREATE TABLE "comandas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"estado" "estado_comanda" DEFAULT 'pendiente' NOT NULL,
	"intentos" integer DEFAULT 0 NOT NULL,
	"reservada_hasta" timestamp with time zone,
	"ultimo_error" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comandas_pedido_id_unique" UNIQUE("pedido_id"),
	CONSTRAINT "comandas_intentos_no_negativos" CHECK ("comandas"."intentos" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cuentas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mesa_id" uuid NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"abierta" boolean DEFAULT true NOT NULL,
	"abierta_en" timestamp with time zone DEFAULT now() NOT NULL,
	"cerrada_en" timestamp with time zone,
	CONSTRAINT "cuentas_version_no_negativa" CHECK ("cuentas"."version" >= 0),
	CONSTRAINT "cuentas_estado_cierre" CHECK (("cuentas"."abierta" = true AND "cuentas"."cerrada_en" IS NULL) OR ("cuentas"."abierta" = false AND "cuentas"."cerrada_en" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "detalle_pedido" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pedido_id" uuid NOT NULL,
	"producto_id" uuid NOT NULL,
	"nombre_producto" text NOT NULL,
	"precio_unitario" integer NOT NULL,
	"cantidad" integer NOT NULL,
	"nota" text,
	CONSTRAINT "detalle_precio_positivo" CHECK ("detalle_pedido"."precio_unitario" > 0),
	CONSTRAINT "detalle_cantidad_positiva" CHECK ("detalle_pedido"."cantidad" > 0)
);
--> statement-breakpoint
CREATE TABLE "mesas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"numero" integer NOT NULL,
	"activa" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mesas_numero_unique" UNIQUE("numero"),
	CONSTRAINT "mesas_numero_positivo" CHECK ("mesas"."numero" > 0)
);
--> statement-breakpoint
CREATE TABLE "operaciones" (
	"actor_id" uuid NOT NULL,
	"clave" text NOT NULL,
	"huella" text NOT NULL,
	"estado_http" integer NOT NULL,
	"respuesta" jsonb NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "operaciones_actor_id_clave_pk" PRIMARY KEY("actor_id","clave")
);
--> statement-breakpoint
CREATE TABLE "pagos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"mesa_numero" integer NOT NULL,
	"medio" "medio_pago" NOT NULL,
	"importe" integer NOT NULL,
	"cobrado_por" uuid NOT NULL,
	"cobrado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pagos_cuenta_id_unique" UNIQUE("cuenta_id"),
	CONSTRAINT "pagos_importe_positivo" CHECK ("pagos"."importe" > 0),
	CONSTRAINT "pagos_mesa_positiva" CHECK ("pagos"."mesa_numero" > 0)
);
--> statement-breakpoint
CREATE TABLE "pedidos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cuenta_id" uuid NOT NULL,
	"numero" integer NOT NULL,
	"enviado_por" uuid NOT NULL,
	"enviado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"estado" "estado_pedido" DEFAULT 'pendiente' NOT NULL,
	"resuelto_por" uuid,
	"resuelto_en" timestamp with time zone,
	CONSTRAINT "pedidos_numero_positivo" CHECK ("pedidos"."numero" > 0),
	CONSTRAINT "pedidos_resolucion_consistente" CHECK (("pedidos"."estado" = 'pendiente' AND "pedidos"."resuelto_por" IS NULL AND "pedidos"."resuelto_en" IS NULL) OR ("pedidos"."estado" <> 'pendiente' AND "pedidos"."resuelto_por" IS NOT NULL AND "pedidos"."resuelto_en" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "productos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"precio" integer NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "productos_precio_positivo" CHECK ("productos"."precio" > 0)
);
--> statement-breakpoint
CREATE TABLE "sesiones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"usuario_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_en" timestamp with time zone NOT NULL,
	"revocada_en" timestamp with time zone,
	CONSTRAINT "sesiones_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "usuarios" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"nombre" text NOT NULL,
	"rol" "rol_usuario" NOT NULL,
	"usuario" text,
	"credencial_hash" text NOT NULL,
	"activo" boolean DEFAULT true NOT NULL,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usuarios_usuario_unique" UNIQUE("usuario"),
	CONSTRAINT "usuarios_admin_requiere_usuario" CHECK ("usuarios"."rol" = 'mesero' OR "usuarios"."usuario" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "comandas" ADD CONSTRAINT "comandas_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cuentas" ADD CONSTRAINT "cuentas_mesa_id_mesas_id_fk" FOREIGN KEY ("mesa_id") REFERENCES "public"."mesas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detalle_pedido" ADD CONSTRAINT "detalle_pedido_pedido_id_pedidos_id_fk" FOREIGN KEY ("pedido_id") REFERENCES "public"."pedidos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detalle_pedido" ADD CONSTRAINT "detalle_pedido_producto_id_productos_id_fk" FOREIGN KEY ("producto_id") REFERENCES "public"."productos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operaciones" ADD CONSTRAINT "operaciones_actor_id_usuarios_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_cuenta_id_cuentas_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuentas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_cobrado_por_usuarios_id_fk" FOREIGN KEY ("cobrado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_cuenta_id_cuentas_id_fk" FOREIGN KEY ("cuenta_id") REFERENCES "public"."cuentas"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_enviado_por_usuarios_id_fk" FOREIGN KEY ("enviado_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pedidos" ADD CONSTRAINT "pedidos_resuelto_por_usuarios_id_fk" FOREIGN KEY ("resuelto_por") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sesiones" ADD CONSTRAINT "sesiones_usuario_id_usuarios_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "public"."usuarios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "comandas_cola_idx" ON "comandas" USING btree ("estado","creado_en");--> statement-breakpoint
CREATE UNIQUE INDEX "cuentas_una_abierta_por_mesa" ON "cuentas" USING btree ("mesa_id") WHERE "cuentas"."abierta" = true;--> statement-breakpoint
CREATE INDEX "detalle_pedido_pedido_idx" ON "detalle_pedido" USING btree ("pedido_id");--> statement-breakpoint
CREATE INDEX "pagos_cobrado_en_idx" ON "pagos" USING btree ("cobrado_en");--> statement-breakpoint
CREATE UNIQUE INDEX "pedidos_numero_por_cuenta" ON "pedidos" USING btree ("cuenta_id","numero");--> statement-breakpoint
CREATE INDEX "sesiones_usuario_idx" ON "sesiones" USING btree ("usuario_id");