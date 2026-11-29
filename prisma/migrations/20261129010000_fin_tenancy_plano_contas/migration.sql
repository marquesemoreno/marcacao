-- Módulo financeiro/BPO, base (docs/PLANO_MODULO_FINANCEIRO.md §3 e §7.1).
-- Só tabelas novas: nenhuma tabela quente (Message/Contact/Appointment) muda.

-- AlterEnum
ALTER TYPE "user_role" ADD VALUE 'BPO';

-- CreateTable
CREATE TABLE "fin_escritorios" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "cnpj" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_escritorios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_membros" (
    "id" TEXT NOT NULL,
    "escritorio_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "papel" TEXT NOT NULL,
    "ativo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "fin_membros_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_entidades" (
    "id" TEXT NOT NULL,
    "escritorio_id" TEXT,
    "clinic_id" TEXT,
    "tipo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "documento" TEXT,
    "regime_tributario" TEXT,
    "fonte_lancamentos" TEXT NOT NULL DEFAULT 'CONECTA',
    "fonte_desde" DATE,
    "materialidade_bp" INTEGER NOT NULL DEFAULT 1000,
    "materialidade_centavos" BIGINT NOT NULL DEFAULT 100000,
    "saldo_minimo_centavos" BIGINT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_entidades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_entidade_acessos" (
    "entidade_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "papel" TEXT NOT NULL,
    "profissional_id" TEXT,

    CONSTRAINT "fin_entidade_acessos_pkey" PRIMARY KEY ("entidade_id","user_id")
);

-- CreateTable
CREATE TABLE "fin_plano_contas" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT,
    "pai_id" TEXT,
    "codigo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "grupo_dre" TEXT NOT NULL,
    "aceita_lancamento" BOOLEAN NOT NULL DEFAULT true,
    "origem" TEXT NOT NULL DEFAULT 'CONECTA',
    "origem_id" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "fin_plano_contas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fin_escritorios_cnpj_key" ON "fin_escritorios"("cnpj");

-- CreateIndex
CREATE INDEX "fin_membros_user_id_idx" ON "fin_membros"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_membros_escritorio_id_user_id_key" ON "fin_membros"("escritorio_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_entidades_clinic_id_key" ON "fin_entidades"("clinic_id");

-- CreateIndex
CREATE INDEX "fin_entidades_escritorio_id_idx" ON "fin_entidades"("escritorio_id");

-- CreateIndex
CREATE INDEX "fin_entidade_acessos_user_id_idx" ON "fin_entidade_acessos"("user_id");

-- CreateIndex
CREATE INDEX "fin_plano_contas_pai_id_idx" ON "fin_plano_contas"("pai_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_plano_contas_entidade_id_codigo_key" ON "fin_plano_contas"("entidade_id", "codigo");

-- AddForeignKey
ALTER TABLE "fin_membros" ADD CONSTRAINT "fin_membros_escritorio_id_fkey" FOREIGN KEY ("escritorio_id") REFERENCES "fin_escritorios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_membros" ADD CONSTRAINT "fin_membros_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_escritorio_id_fkey" FOREIGN KEY ("escritorio_id") REFERENCES "fin_escritorios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_entidade_acessos" ADD CONSTRAINT "fin_entidade_acessos_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_entidade_acessos" ADD CONSTRAINT "fin_entidade_acessos_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_plano_contas" ADD CONSTRAINT "fin_plano_contas_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_plano_contas" ADD CONSTRAINT "fin_plano_contas_pai_id_fkey" FOREIGN KEY ("pai_id") REFERENCES "fin_plano_contas"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Domínios fechados (o Prisma guarda como texto; o banco garante o valor).
ALTER TABLE "fin_membros" ADD CONSTRAINT "fin_membros_papel_check"
  CHECK ("papel" IN ('SOCIO','ANALISTA','CONTADOR_LEITURA'));
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_tipo_check"
  CHECK ("tipo" IN ('CLINICA_PJ','PROFISSIONAL_PF','PROFISSIONAL_PJ'));
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_regime_check"
  CHECK ("regime_tributario" IS NULL OR "regime_tributario" IN ('SIMPLES','PRESUMIDO','REAL','PF_CARNE_LEAO'));
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_fonte_check"
  CHECK ("fonte_lancamentos" IN ('CONECTA','NIBO','ERP'));
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_materialidade_check"
  CHECK ("materialidade_bp" >= 0 AND "materialidade_centavos" >= 0);
ALTER TABLE "fin_entidade_acessos" ADD CONSTRAINT "fin_entidade_acessos_papel_check"
  CHECK ("papel" IN ('GESTOR','PROFISSIONAL'));
ALTER TABLE "fin_plano_contas" ADD CONSTRAINT "fin_plano_contas_grupo_dre_check"
  CHECK ("grupo_dre" IN ('RECEITA_BRUTA','DEDUCAO','CUSTO_DIRETO','DESPESA_PESSOAL','DESPESA_OCUPACAO',
    'DESPESA_ADMIN','DESPESA_MARKETING','RESULTADO_FINANCEIRO','IMPOSTO_LUCRO','NAO_OPERACIONAL','TRANSFERENCIA'));
ALTER TABLE "fin_plano_contas" ADD CONSTRAINT "fin_plano_contas_origem_check"
  CHECK ("origem" IN ('CONECTA','NIBO','ERP'));

-- No modelo padrão (entidade_id nulo) o código também é único: o UNIQUE acima trata
-- NULL como distinto e deixaria duplicar "3.1" no modelo.
CREATE UNIQUE INDEX "fin_plano_contas_modelo_codigo_key" ON "fin_plano_contas"("codigo") WHERE "entidade_id" IS NULL;
-- Importado do Nibo/ERP: importar de novo atualiza, nunca duplica (plano §3.2).
CREATE UNIQUE INDEX "fin_plano_contas_origem_key" ON "fin_plano_contas"("entidade_id", "origem", "origem_id") WHERE "origem_id" IS NOT NULL;

-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "fin_escritorios" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_membros" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_entidades" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_entidade_acessos" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_plano_contas" ENABLE ROW LEVEL SECURITY;
