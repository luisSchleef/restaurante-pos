CREATE TABLE "intentos_acceso" (
	"clave" text PRIMARY KEY NOT NULL,
	"fallos" integer DEFAULT 0 NOT NULL,
	"bloqueado_hasta" timestamp with time zone,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intentos_acceso_fallos_no_negativos" CHECK ("intentos_acceso"."fallos" >= 0)
);
--> statement-breakpoint
CREATE INDEX "intentos_acceso_actualizado_idx" ON "intentos_acceso" USING btree ("actualizado_en");