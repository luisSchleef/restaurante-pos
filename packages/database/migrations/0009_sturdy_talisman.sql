ALTER TABLE "estado_conector_impresion" DROP CONSTRAINT "estado_conector_respaldo_puerto_valido";--> statement-breakpoint
ALTER TABLE "estado_conector_impresion" DROP CONSTRAINT "estado_conector_respaldo_papel_valido";--> statement-breakpoint
ALTER TABLE "estado_conector_impresion" DROP COLUMN "respaldo_host";--> statement-breakpoint
ALTER TABLE "estado_conector_impresion" DROP COLUMN "respaldo_puerto";--> statement-breakpoint
ALTER TABLE "estado_conector_impresion" DROP COLUMN "respaldo_papel";