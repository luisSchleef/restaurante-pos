CREATE TYPE "public"."estado_prueba_impresion" AS ENUM('pendiente', 'en_proceso', 'completada', 'fallida', 'expirada');--> statement-breakpoint
CREATE TYPE "public"."tipo_prueba_impresion" AS ENUM('conexion', 'ticket');--> statement-breakpoint
CREATE TABLE "configuracion_impresion" (
	"id" integer PRIMARY KEY NOT NULL,
	"nombre" text DEFAULT 'Cocina' NOT NULL,
	"host" text,
	"puerto" integer DEFAULT 9100 NOT NULL,
	"papel" integer DEFAULT 80 NOT NULL,
	"activa" boolean DEFAULT false NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "configuracion_impresion_unica" CHECK ("configuracion_impresion"."id" = 1),
	CONSTRAINT "configuracion_impresion_puerto_valido" CHECK ("configuracion_impresion"."puerto" >= 1 AND "configuracion_impresion"."puerto" <= 65535),
	CONSTRAINT "configuracion_impresion_papel_valido" CHECK ("configuracion_impresion"."papel" IN (58, 80)),
	CONSTRAINT "configuracion_impresion_activa_requiere_host" CHECK ("configuracion_impresion"."activa" = false OR "configuracion_impresion"."host" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "estado_conector_impresion" (
	"id" integer PRIMARY KEY NOT NULL,
	"ultima_comunicacion_en" timestamp with time zone NOT NULL,
	"respaldo_host" text,
	"respaldo_puerto" integer,
	"respaldo_papel" integer,
	CONSTRAINT "estado_conector_impresion_unico" CHECK ("estado_conector_impresion"."id" = 1),
	CONSTRAINT "estado_conector_respaldo_puerto_valido" CHECK ("estado_conector_impresion"."respaldo_puerto" IS NULL OR ("estado_conector_impresion"."respaldo_puerto" >= 1 AND "estado_conector_impresion"."respaldo_puerto" <= 65535)),
	CONSTRAINT "estado_conector_respaldo_papel_valido" CHECK ("estado_conector_impresion"."respaldo_papel" IS NULL OR "estado_conector_impresion"."respaldo_papel" IN (58, 80))
);
--> statement-breakpoint
CREATE TABLE "pruebas_impresion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tipo" "tipo_prueba_impresion" NOT NULL,
	"estado" "estado_prueba_impresion" DEFAULT 'pendiente' NOT NULL,
	"host" text NOT NULL,
	"puerto" integer NOT NULL,
	"papel" integer NOT NULL,
	"nombre_impresora" text NOT NULL,
	"mensaje" text,
	"creado_en" timestamp with time zone DEFAULT now() NOT NULL,
	"expira_en" timestamp with time zone NOT NULL,
	"resuelto_en" timestamp with time zone,
	CONSTRAINT "pruebas_impresion_puerto_valido" CHECK ("pruebas_impresion"."puerto" >= 1 AND "pruebas_impresion"."puerto" <= 65535),
	CONSTRAINT "pruebas_impresion_papel_valido" CHECK ("pruebas_impresion"."papel" IN (58, 80))
);
--> statement-breakpoint
CREATE INDEX "pruebas_impresion_estado_creado_idx" ON "pruebas_impresion" USING btree ("estado","creado_en");