-- 2c: conta reembolsável — sócio ou funcionário que pagou a despesa do próprio bolso.
ALTER TABLE "fin_titulos" ADD COLUMN "reembolso_contraparte_id" TEXT;
ALTER TABLE "fin_titulos" ADD CONSTRAINT "fin_titulos_reembolso_contraparte_id_fkey" FOREIGN KEY ("reembolso_contraparte_id") REFERENCES "fin_contrapartes"("id") ON DELETE SET NULL ON UPDATE CASCADE;
