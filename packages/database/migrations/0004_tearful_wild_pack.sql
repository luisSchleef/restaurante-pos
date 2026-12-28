ALTER TABLE "configuracion" ALTER COLUMN "nombre_restaurante" SET DEFAULT 'Restaurante';--> statement-breakpoint
UPDATE "configuracion" SET "nombre_restaurante" = 'Restaurante' WHERE "id" = 1 AND "nombre_restaurante" = 'Mercado';
