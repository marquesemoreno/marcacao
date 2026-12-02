-- Contas obrigatórias por empresa (Prioridade 2, item 7): o valor médio de cada conta que
-- todo mês tem de aparecer. Base do aviso "faltou lançar" e da DRE arbitrada.
CREATE TABLE "fin_contas_obrigatorias" (
  "id" TEXT NOT NULL,
  "entidade_id" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "conta_id" TEXT NOT NULL,
  "contraparte_id" TEXT,
  "valor_medio_centavos" BIGINT NOT NULL,
  "dia_vencimento" INTEGER,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fin_contas_obrigatorias_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fin_contas_obrigatorias_valor_check" CHECK ("valor_medio_centavos" >= 0),
  CONSTRAINT "fin_contas_obrigatorias_dia_check" CHECK ("dia_vencimento" IS NULL OR "dia_vencimento" BETWEEN 1 AND 31)
);
CREATE INDEX "fin_contas_obrigatorias_entidade_id_idx" ON "fin_contas_obrigatorias"("entidade_id");
ALTER TABLE "fin_contas_obrigatorias" ADD CONSTRAINT "fin_contas_obrigatorias_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Mesma regra das outras tabelas do financeiro: só o servidor (service role) lê e grava.
ALTER TABLE "fin_contas_obrigatorias" ENABLE ROW LEVEL SECURITY;
