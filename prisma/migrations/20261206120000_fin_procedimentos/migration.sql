-- Precificação de procedimento (Prioridade 3, item 17).
CREATE TABLE "fin_procedimentos" (
  "id" TEXT NOT NULL,
  "entidade_id" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "duracao_min" INTEGER NOT NULL,
  "insumos_centavos" BIGINT NOT NULL DEFAULT 0,
  "repasse_bp" INTEGER NOT NULL DEFAULT 0,
  "repasse_fixo_centavos" BIGINT NOT NULL DEFAULT 0,
  "margem_alvo_bp" INTEGER NOT NULL DEFAULT 2000,
  "precos" JSONB NOT NULL DEFAULT '[]',
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "atualizado_por" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fin_procedimentos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fin_procedimentos_valores_check" CHECK ("duracao_min" > 0 AND "insumos_centavos" >= 0 AND "repasse_fixo_centavos" >= 0 AND "repasse_bp" BETWEEN 0 AND 10000 AND "margem_alvo_bp" BETWEEN 0 AND 9900)
);
CREATE INDEX "fin_procedimentos_entidade_id_ativo_idx" ON "fin_procedimentos"("entidade_id", "ativo");
ALTER TABLE "fin_procedimentos" ADD CONSTRAINT "fin_procedimentos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fin_procedimentos" ENABLE ROW LEVEL SECURITY;
