-- Imobilizado e balanço patrimonial gerencial (Prioridade 3, item 16).
CREATE TABLE "fin_bens" (
  "id" TEXT NOT NULL,
  "entidade_id" TEXT NOT NULL,
  "descricao" TEXT NOT NULL,
  "categoria" TEXT NOT NULL,
  "aquisicao" DATE NOT NULL,
  "valor_centavos" BIGINT NOT NULL,
  "residual_centavos" BIGINT NOT NULL DEFAULT 0,
  "vida_util_meses" INTEGER NOT NULL,
  "baixa" DATE,
  "ativo" BOOLEAN NOT NULL DEFAULT true,
  "atualizado_por" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fin_bens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fin_bens_valores_check" CHECK ("valor_centavos" > 0 AND "residual_centavos" >= 0 AND "residual_centavos" <= "valor_centavos" AND "vida_util_meses" > 0)
);
CREATE INDEX "fin_bens_entidade_id_ativo_idx" ON "fin_bens"("entidade_id", "ativo");
ALTER TABLE "fin_bens" ADD CONSTRAINT "fin_bens_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fin_bens" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "fin_balanco_itens" (
  "id" TEXT NOT NULL,
  "entidade_id" TEXT NOT NULL,
  "grupo" TEXT NOT NULL,
  "descricao" TEXT NOT NULL,
  "valor_centavos" BIGINT NOT NULL,
  "atualizado_por" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fin_balanco_itens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fin_balanco_itens_grupo_check" CHECK ("grupo" IN ('AC', 'ANC', 'PC', 'PNC', 'PL'))
);
CREATE INDEX "fin_balanco_itens_entidade_id_idx" ON "fin_balanco_itens"("entidade_id");
ALTER TABLE "fin_balanco_itens" ADD CONSTRAINT "fin_balanco_itens_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fin_balanco_itens" ENABLE ROW LEVEL SECURITY;
