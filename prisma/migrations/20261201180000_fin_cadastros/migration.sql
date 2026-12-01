-- Financeiro, fase B1: cadastros. Centros de custo em árvore (empresa → filial → setor),
-- contrapartes, contas bancárias, filial como entidade ligada à matriz (grupo_id) e o papel do
-- sistema nas contas do plano. Ver ARQUITETURA_BPO_FINANCEIRO.md §4.9 e §6.1.

-- AlterTable
ALTER TABLE "fin_entidades" ADD COLUMN     "grupo_id" TEXT;

-- AlterTable
ALTER TABLE "fin_plano_contas" ADD COLUMN     "papel_sistema" TEXT;

-- CreateTable
CREATE TABLE "fin_centros_custo" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "pai_id" TEXT,
    "nome" TEXT NOT NULL,
    "codigo" TEXT,
    "tipo" TEXT NOT NULL,
    "documento" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'CONECTA',
    "origem_id" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_centros_custo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_contrapartes" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "documento" TEXT,
    "cpf_cifrado" TEXT,
    "cpf_final" CHAR(2),
    "registro_ans" TEXT,
    "prazo_recebimento_dias" INTEGER,
    "email" TEXT,
    "telefone" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'CONECTA',
    "origem_id" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_contrapartes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fin_contas_bancarias" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "banco_codigo" TEXT,
    "agencia" TEXT,
    "conta" TEXT,
    "apelido" TEXT NOT NULL,
    "saldo_inicial_centavos" BIGINT NOT NULL DEFAULT 0,
    "saldo_inicial_data" DATE NOT NULL,
    "origem" TEXT NOT NULL DEFAULT 'CONECTA',
    "origem_id" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_contas_bancarias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fin_centros_custo_entidade_id_idx" ON "fin_centros_custo"("entidade_id");

-- CreateIndex
CREATE INDEX "fin_centros_custo_pai_id_idx" ON "fin_centros_custo"("pai_id");

-- CreateIndex
CREATE INDEX "fin_contrapartes_entidade_id_documento_idx" ON "fin_contrapartes"("entidade_id", "documento");

-- CreateIndex
CREATE UNIQUE INDEX "fin_contrapartes_entidade_id_origem_origem_id_key" ON "fin_contrapartes"("entidade_id", "origem", "origem_id");

-- CreateIndex
CREATE UNIQUE INDEX "fin_contas_bancarias_entidade_id_apelido_key" ON "fin_contas_bancarias"("entidade_id", "apelido");

-- CreateIndex
CREATE INDEX "fin_entidades_grupo_id_idx" ON "fin_entidades"("grupo_id");

-- AddForeignKey
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_grupo_id_fkey" FOREIGN KEY ("grupo_id") REFERENCES "fin_entidades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_centros_custo" ADD CONSTRAINT "fin_centros_custo_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_centros_custo" ADD CONSTRAINT "fin_centros_custo_pai_id_fkey" FOREIGN KEY ("pai_id") REFERENCES "fin_centros_custo"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_contrapartes" ADD CONSTRAINT "fin_contrapartes_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_contas_bancarias" ADD CONSTRAINT "fin_contas_bancarias_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Tipos e papéis válidos.
ALTER TABLE "fin_centros_custo" ADD CONSTRAINT "fin_centros_custo_tipo_check" CHECK ("tipo" IN ('EMPRESA','FILIAL','SETOR','UNIDADE','ESPECIALIDADE','PROFISSIONAL','SALA','PROJETO','ADMINISTRATIVO'));
ALTER TABLE "fin_contrapartes" ADD CONSTRAINT "fin_contrapartes_tipo_check" CHECK ("tipo" IN ('CLIENTE','CONVENIO','ADQUIRENTE','FORNECEDOR','PROFISSIONAL','ORGAO_PUBLICO','PACIENTE','OUTRO'));
ALTER TABLE "fin_contas_bancarias" ADD CONSTRAINT "fin_contas_bancarias_tipo_check" CHECK ("tipo" IN ('CORRENTE','POUPANCA','CAIXA_FISICO','ADQUIRENTE','APLICACAO','CARTAO_CREDITO'));
ALTER TABLE "fin_entidades" ADD CONSTRAINT "fin_entidades_grupo_check" CHECK ("grupo_id" IS NULL OR "grupo_id" <> "id");
ALTER TABLE "fin_plano_contas" ADD CONSTRAINT "fin_plano_contas_papel_sistema_check" CHECK ("papel_sistema" IS NULL OR "papel_sistema" IN (
  'IMPOSTO_SOBRE_RECEITA','IMPOSTO_SOBRE_LUCRO',
  'RETENCAO_ISS','RETENCAO_IRRF','RETENCAO_PIS','RETENCAO_COFINS','RETENCAO_CSLL','RETENCAO_INSS',
  'TARIFA_BANCARIA','TAXA_CARTAO','JUROS_PAGOS','JUROS_RECEBIDOS','DESCONTO_CONCEDIDO','DESCONTO_OBTIDO',
  'PRO_LABORE','DISTRIBUICAO_LUCROS'));

-- Cada papel aponta para uma única conta por empresa (o modelo conta como uma "empresa").
CREATE UNIQUE INDEX "fin_plano_contas_papel_key" ON "fin_plano_contas" (COALESCE("entidade_id", 'MODELO'), "papel_sistema") WHERE "papel_sistema" IS NOT NULL;
-- Nome único só entre irmãos: "Recepção" pode repetir em filiais diferentes.
CREATE UNIQUE INDEX "fin_centros_custo_irmaos_nome_key" ON "fin_centros_custo" ("entidade_id", COALESCE("pai_id", ''), lower(btrim("nome")));
-- O mesmo CNPJ não vira duas contrapartes na mesma empresa.
CREATE UNIQUE INDEX "fin_contrapartes_documento_key" ON "fin_contrapartes" ("entidade_id", "documento") WHERE "documento" IS NOT NULL;

-- Centro de custo: sem ciclo e pai da mesma empresa.
CREATE OR REPLACE FUNCTION fin_centro_valido() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pai_id IS NULL THEN RETURN NEW; END IF;
  IF (SELECT entidade_id FROM fin_centros_custo WHERE id = NEW.pai_id) IS DISTINCT FROM NEW.entidade_id THEN
    RAISE EXCEPTION 'O centro pai é de outra empresa';
  END IF;
  IF EXISTS (
    WITH RECURSIVE sobe(id, pai_id) AS (
      SELECT id, pai_id FROM fin_centros_custo WHERE id = NEW.pai_id
      UNION SELECT c.id, c.pai_id FROM fin_centros_custo c JOIN sobe s ON c.id = s.pai_id)
    SELECT 1 FROM sobe WHERE id = NEW.id) THEN
    RAISE EXCEPTION 'Um centro de custo não pode ficar dentro dele mesmo';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_centros_custo_valido BEFORE INSERT OR UPDATE OF pai_id, entidade_id ON fin_centros_custo
  FOR EACH ROW EXECUTE FUNCTION fin_centro_valido();

-- Conta com papel do sistema não pode ser apagada (pode ser renomeada e movida).
CREATE OR REPLACE FUNCTION fin_conta_papel_protegida() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.papel_sistema IS NOT NULL THEN
    RAISE EXCEPTION 'A conta "%" tem o papel %: passe o papel para outra conta antes de apagar', OLD.nome, OLD.papel_sistema;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER fin_plano_contas_papel_protegido BEFORE DELETE ON fin_plano_contas
  FOR EACH ROW EXECUTE FUNCTION fin_conta_papel_protegida();

-- Papéis no plano modelo, nas contas que já existem. Os outros (retenções, juros, tarifa,
-- pró-labore) ganham conta quando as subcontas forem criadas.
UPDATE "fin_plano_contas" SET "papel_sistema" = 'IMPOSTO_SOBRE_RECEITA' WHERE "entidade_id" IS NULL AND "codigo" = '2.1';
UPDATE "fin_plano_contas" SET "papel_sistema" = 'TAXA_CARTAO'           WHERE "entidade_id" IS NULL AND "codigo" = '3.3';
UPDATE "fin_plano_contas" SET "papel_sistema" = 'IMPOSTO_SOBRE_LUCRO'   WHERE "entidade_id" IS NULL AND "codigo" = '6';
UPDATE "fin_plano_contas" SET "papel_sistema" = 'DISTRIBUICAO_LUCROS'   WHERE "entidade_id" IS NULL AND "codigo" = '7.3';

-- Mesma trava das outras tabelas: acesso só pelo servidor (RLS ligado, sem política).
ALTER TABLE "fin_centros_custo" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_contrapartes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "fin_contas_bancarias" ENABLE ROW LEVEL SECURITY;
