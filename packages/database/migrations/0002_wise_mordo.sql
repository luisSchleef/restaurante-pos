CREATE TABLE "configuracion" (
	"id" integer PRIMARY KEY NOT NULL,
	"nombre_restaurante" text DEFAULT 'Mercado' NOT NULL,
	"actualizado_en" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "configuracion_unica" CHECK ("configuracion"."id" = 1)
);
