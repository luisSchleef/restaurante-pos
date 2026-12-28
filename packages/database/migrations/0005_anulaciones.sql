ALTER TABLE "comandas" DROP CONSTRAINT "comandas_pedido_id_unique";--> statement-breakpoint
ALTER TABLE "comandas" ADD COLUMN "anulacion" jsonb;--> statement-breakpoint
ALTER TABLE "comandas" ADD COLUMN "espera_original" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "comanda_original_por_pedido" ON "comandas" USING btree ("pedido_id") WHERE "comandas"."anulacion" is null;