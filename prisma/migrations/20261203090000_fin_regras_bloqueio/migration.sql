-- AlterTable
ALTER TABLE "fin_contas_bancarias" ADD COLUMN     "bloqueado_ate" DATE,
ADD COLUMN     "bloqueado_por" TEXT,
ADD COLUMN     "liberado_ate" TIMESTAMP(3),
ADD COLUMN     "liberado_motivo" TEXT,
ADD COLUMN     "liberado_por" TEXT;

-- CreateTable
CREATE TABLE "fin_regras_conciliacao" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "conta_bancaria_id" TEXT,
    "sentido" TEXT NOT NULL,
    "juncao" TEXT NOT NULL DEFAULT 'TODAS',
    "condicoes" JSONB NOT NULL,
    "acao" TEXT NOT NULL,
    "despesa_conta_id" TEXT,
    "despesa_centro_custo_id" TEXT,
    "despesa_contraparte_id" TEXT,
    "despesa_descricao" TEXT,
    "criado_por" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fin_regras_conciliacao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "fin_regras_conciliacao_entidade_id_ativa_ordem_idx" ON "fin_regras_conciliacao"("entidade_id", "ativa", "ordem");

-- AddForeignKey
ALTER TABLE "fin_extrato_linhas" ADD CONSTRAINT "fin_extrato_linhas_regra_id_fkey" FOREIGN KEY ("regra_id") REFERENCES "fin_regras_conciliacao"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_regras_conciliacao" ADD CONSTRAINT "fin_regras_conciliacao_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fin_regras_conciliacao" ADD CONSTRAINT "fin_regras_conciliacao_conta_bancaria_id_fkey" FOREIGN KEY ("conta_bancaria_id") REFERENCES "fin_contas_bancarias"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ───────────── Regras SE/ENTÃO (B4b) ─────────────
ALTER TABLE "fin_regras_conciliacao"
  ADD CONSTRAINT "fin_regras_sentido_check" CHECK ("sentido" IN ('ENTRADA','SAIDA','AMBOS')),
  ADD CONSTRAINT "fin_regras_juncao_check" CHECK ("juncao" IN ('TODAS','QUALQUER')),
  ADD CONSTRAINT "fin_regras_acao_check" CHECK ("acao" IN ('DESPESA','TARIFA','IGNORAR')),
  ADD CONSTRAINT "fin_regras_condicoes_check" CHECK (jsonb_typeof("condicoes") = 'array' AND jsonb_array_length("condicoes") BETWEEN 1 AND 5),
  ADD CONSTRAINT "fin_regras_despesa_check" CHECK (
    ("acao" = 'DESPESA' AND "sentido" = 'SAIDA' AND "despesa_conta_id" IS NOT NULL AND COALESCE(btrim("despesa_descricao"), '') <> '')
    OR ("acao" <> 'DESPESA' AND "despesa_conta_id" IS NULL)
  );

CREATE OR REPLACE FUNCTION fin_regra_valida() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.conta_bancaria_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fin_contas_bancarias c WHERE c.id = NEW.conta_bancaria_id AND c.entidade_id = NEW.entidade_id) THEN
    RAISE EXCEPTION 'Conta bancária de outra empresa';
  END IF;
  IF NEW.despesa_conta_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fin_plano_contas p WHERE p.id = NEW.despesa_conta_id AND (p.entidade_id = NEW.entidade_id OR p.entidade_id IS NULL)) THEN
    RAISE EXCEPTION 'Conta do plano de outra empresa';
  END IF;
  IF NEW.despesa_centro_custo_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fin_centros_custo x WHERE x.id = NEW.despesa_centro_custo_id AND x.entidade_id = NEW.entidade_id) THEN
    RAISE EXCEPTION 'Centro de custo de outra empresa';
  END IF;
  IF NEW.despesa_contraparte_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fin_contrapartes x WHERE x.id = NEW.despesa_contraparte_id AND x.entidade_id = NEW.entidade_id) THEN
    RAISE EXCEPTION 'Fornecedor de outra empresa';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_regras_valida BEFORE INSERT OR UPDATE ON fin_regras_conciliacao FOR EACH ROW EXECUTE FUNCTION fin_regra_valida();

CREATE OR REPLACE FUNCTION fin_linha_regra_valida() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.regra_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fin_regras_conciliacao r WHERE r.id = NEW.regra_id AND r.entidade_id = NEW.entidade_id) THEN
    RAISE EXCEPTION 'Regra de outra empresa';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_extrato_linhas_regra BEFORE INSERT OR UPDATE OF regra_id ON fin_extrato_linhas FOR EACH ROW EXECUTE FUNCTION fin_linha_regra_valida();

ALTER TABLE "fin_regras_conciliacao" ENABLE ROW LEVEL SECURITY;

-- ───────────── Bloquear saldo (B4b) ─────────────
-- Até bloqueado_ate (inclusive) nada entra, sai ou é desconciliado — salvo durante a liberação
-- temporária (liberado_ate, gravado em UTC). Mensagem com o marcador BLOQUEIO|…| para a tela.
ALTER TABLE "fin_contas_bancarias"
  ADD CONSTRAINT "fin_contas_liberacao_check" CHECK ("liberado_ate" IS NULL OR COALESCE(btrim("liberado_motivo"), '') <> '');

CREATE OR REPLACE FUNCTION fin_bloqueio_de(p_conta text, p_data date) RETURNS text LANGUAGE sql STABLE AS $fn$
  SELECT to_char(c.bloqueado_ate, 'DD/MM/YYYY') FROM fin_contas_bancarias c
   WHERE c.id = p_conta AND c.bloqueado_ate IS NOT NULL AND p_data <= c.bloqueado_ate
     AND (c.liberado_ate IS NULL OR c.liberado_ate <= (now() AT TIME ZONE 'UTC'))
$fn$;

CREATE OR REPLACE FUNCTION fin_movimento_bloqueio() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE ate text;
BEGIN
  ate := fin_bloqueio_de(NEW.conta_bancaria_id, NEW.data_caixa);
  IF ate IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEIO|A conta está com o saldo bloqueado até %: peça a liberação para lançar nesse período.|', ate;
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_movimentos_bloqueio BEFORE INSERT ON fin_movimentos FOR EACH ROW EXECUTE FUNCTION fin_movimento_bloqueio();

CREATE OR REPLACE FUNCTION fin_linha_bloqueio() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE ate text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.ignorada_motivo IS NOT DISTINCT FROM OLD.ignorada_motivo THEN
    RETURN NEW;
  END IF;
  ate := fin_bloqueio_de(NEW.conta_bancaria_id, NEW.data);
  IF ate IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEIO|A conta está com o saldo bloqueado até %: peça a liberação para mexer nesse período.|', ate;
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_extrato_linhas_bloqueio BEFORE INSERT OR UPDATE OF status, ignorada_motivo ON fin_extrato_linhas FOR EACH ROW EXECUTE FUNCTION fin_linha_bloqueio();

CREATE OR REPLACE FUNCTION fin_conciliacao_bloqueio() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE ate text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.desfeita_em IS NOT DISTINCT FROM OLD.desfeita_em THEN
    RETURN NEW;
  END IF;
  SELECT COALESCE(fin_bloqueio_de(l.conta_bancaria_id, l.data), fin_bloqueio_de(m.conta_bancaria_id, m.data_caixa)) INTO ate
    FROM fin_extrato_linhas l, fin_movimentos m
   WHERE l.id = NEW.extrato_linha_id AND m.id = NEW.movimento_id;
  IF ate IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEIO|A conta está com o saldo bloqueado até %: peça a liberação para conciliar ou desfazer nesse período.|', ate;
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_conciliacoes_bloqueio BEFORE INSERT OR UPDATE OF desfeita_em ON fin_conciliacoes FOR EACH ROW EXECUTE FUNCTION fin_conciliacao_bloqueio();

-- O saldo inicial sustenta todos os saldos travados: não muda com a conta bloqueada.
CREATE OR REPLACE FUNCTION fin_conta_saldo_bloqueado() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD.bloqueado_ate IS NOT NULL
     AND (NEW.saldo_inicial_centavos IS DISTINCT FROM OLD.saldo_inicial_centavos OR NEW.saldo_inicial_data IS DISTINCT FROM OLD.saldo_inicial_data)
     AND (OLD.liberado_ate IS NULL OR OLD.liberado_ate <= (now() AT TIME ZONE 'UTC')) THEN
    RAISE EXCEPTION 'BLOQUEIO|O saldo inicial não muda com a conta bloqueada (até %).|', to_char(OLD.bloqueado_ate, 'DD/MM/YYYY');
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER fin_contas_bancarias_saldo_bloqueado BEFORE UPDATE OF saldo_inicial_centavos, saldo_inicial_data ON fin_contas_bancarias FOR EACH ROW EXECUTE FUNCTION fin_conta_saldo_bloqueado();
