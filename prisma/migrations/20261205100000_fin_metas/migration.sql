-- Metas do mês por empresa (Prioridade 2, item 8): faturamento, resultado e teto de gasto.
-- mes = 'AAAA-MM' ou 'PADRAO' (vale para todo mês sem meta própria).
CREATE TABLE "fin_metas" (
  "id" TEXT NOT NULL,
  "entidade_id" TEXT NOT NULL,
  "mes" TEXT NOT NULL,
  "receita_centavos" BIGINT,
  "resultado_centavos" BIGINT,
  "gasto_max_centavos" BIGINT,
  "atualizado_por" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fin_metas_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fin_metas_mes_check" CHECK ("mes" = 'PADRAO' OR "mes" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  CONSTRAINT "fin_metas_valores_check" CHECK (COALESCE("receita_centavos", 0) >= 0 AND COALESCE("gasto_max_centavos", 0) >= 0)
);
CREATE UNIQUE INDEX "fin_metas_entidade_id_mes_key" ON "fin_metas"("entidade_id", "mes");
ALTER TABLE "fin_metas" ADD CONSTRAINT "fin_metas_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fin_metas" ENABLE ROW LEVEL SECURITY;
