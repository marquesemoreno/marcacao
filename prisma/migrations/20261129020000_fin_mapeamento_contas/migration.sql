-- DRE pelo plano padrão: classificação das contas do ERP/Nibo (docs/PLANO_MODULO_FINANCEIRO.md §4.5).
-- Tabela nova; depende de 20261129010000_fin_tenancy_plano_contas.

-- CreateTable
CREATE TABLE "fin_mapeamento_contas" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "origem" TEXT NOT NULL,
    "conta_origem_id" TEXT NOT NULL,
    "conta_origem_nome" TEXT NOT NULL,
    "plano_codigo" TEXT NOT NULL,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_mapeamento_contas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fin_mapeamento_contas_entidade_id_origem_conta_origem_id_key" ON "fin_mapeamento_contas"("entidade_id", "origem", "conta_origem_id");

-- AddForeignKey
ALTER TABLE "fin_mapeamento_contas" ADD CONSTRAINT "fin_mapeamento_contas_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fin_mapeamento_contas" ADD CONSTRAINT "fin_mapeamento_contas_origem_check"
  CHECK ("origem" IN ('ERP','NIBO'));

-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "fin_mapeamento_contas" ENABLE ROW LEVEL SECURITY;
