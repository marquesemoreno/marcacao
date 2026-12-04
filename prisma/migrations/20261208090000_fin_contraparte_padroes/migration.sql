-- 1f: conta e centro padrão por contato (opcionais). Tipos SOCIO e FUNCIONARIO ficam no código (coluna tipo é texto).
ALTER TABLE "fin_contrapartes"
  ADD COLUMN "conta_padrao_id" TEXT,
  ADD COLUMN "centro_padrao_id" TEXT;

ALTER TABLE "fin_contrapartes" ADD CONSTRAINT "fin_contrapartes_conta_padrao_id_fkey" FOREIGN KEY ("conta_padrao_id") REFERENCES "fin_plano_contas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "fin_contrapartes" ADD CONSTRAINT "fin_contrapartes_centro_padrao_id_fkey" FOREIGN KEY ("centro_padrao_id") REFERENCES "fin_centros_custo"("id") ON DELETE SET NULL ON UPDATE CASCADE;
