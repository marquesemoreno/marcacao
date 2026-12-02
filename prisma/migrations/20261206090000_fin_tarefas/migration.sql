-- Tarefas do BPO por cliente (Prioridade 3, item 13). Passo do roteiro do fechamento:
-- mes_ref + chave únicos por empresa (tarefa avulsa tem os dois nulos).
CREATE TABLE "fin_tarefas" (
  "id" TEXT NOT NULL,
  "entidade_id" TEXT NOT NULL,
  "titulo" TEXT NOT NULL,
  "descricao" TEXT,
  "responsavel_id" TEXT,
  "prazo" DATE,
  "mes_ref" TEXT,
  "chave" TEXT,
  "concluida_em" TIMESTAMP(3),
  "concluida_por" TEXT,
  "criado_por" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "fin_tarefas_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fin_tarefas_mes_ref_check" CHECK ("mes_ref" IS NULL OR "mes_ref" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
CREATE UNIQUE INDEX "fin_tarefas_entidade_id_mes_ref_chave_key" ON "fin_tarefas"("entidade_id", "mes_ref", "chave");
CREATE INDEX "fin_tarefas_entidade_id_concluida_em_idx" ON "fin_tarefas"("entidade_id", "concluida_em");
ALTER TABLE "fin_tarefas" ADD CONSTRAINT "fin_tarefas_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "fin_tarefas" ENABLE ROW LEVEL SECURITY;
