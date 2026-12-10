-- Fechar o mês com trava. Tabela nova + gatilhos; nada existente muda.
-- Mês FECHADO não aceita movimento de caixa (data_caixa) nem parte de conta (competência).
CREATE TABLE "fin_fechamentos_mensais" (
    "id" TEXT NOT NULL,
    "entidade_id" TEXT NOT NULL,
    "competencia" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "fechado_por" TEXT,
    "fechado_em" TIMESTAMP(3) NOT NULL,
    "reaberto_por" TEXT,
    "reaberto_em" TIMESTAMP(3),
    "reaberto_motivo" TEXT,

    CONSTRAINT "fin_fechamentos_mensais_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "fin_fechamentos_mensais_entidade_id_competencia_key" ON "fin_fechamentos_mensais"("entidade_id", "competencia");

ALTER TABLE "fin_fechamentos_mensais" ADD CONSTRAINT "fin_fechamentos_mensais_entidade_id_fkey" FOREIGN KEY ("entidade_id") REFERENCES "fin_entidades"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "fin_fechamentos_mensais"
  ADD CONSTRAINT "fin_fechamentos_mensais_competencia_check" CHECK ("competencia" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  ADD CONSTRAINT "fin_fechamentos_mensais_status_check" CHECK ("status" IN ('FECHADO','REABERTO')),
  ADD CONSTRAINT "fin_fechamentos_mensais_motivo_check" CHECK ("status" = 'FECHADO' OR length(btrim(coalesce("reaberto_motivo", ''))) >= 5);

ALTER TABLE "fin_fechamentos_mensais" ENABLE ROW LEVEL SECURITY;

-- Mensagem com o marcador BLOQUEIO|…| para a tela (mesmo padrão do saldo bloqueado).
CREATE OR REPLACE FUNCTION fin_mes_fechado_de(p_entidade text, p_data date) RETURNS text LANGUAGE sql STABLE AS $fn$
  SELECT to_char(p_data, 'MM/YYYY') FROM fin_fechamentos_mensais f
   WHERE f.entidade_id = p_entidade AND f.competencia = to_char(p_data, 'YYYY-MM') AND f.status = 'FECHADO'
$fn$;

-- Apagar a empresa inteira (cascata) não esbarra na trava: a empresa já não existe nessa hora.
CREATE OR REPLACE FUNCTION fin_trava_mes() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE mes text; r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES (CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END), (CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END)) v(j) WHERE j IS NOT NULL LOOP
    CONTINUE WHEN TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM fin_entidades WHERE id = r.j->>'entidade_id');
    mes := fin_mes_fechado_de(r.j->>'entidade_id', (r.j->>TG_ARGV[0])::date);
    IF mes IS NOT NULL THEN
      RAISE EXCEPTION 'BLOQUEIO|O mês % está fechado. Para mudar algo nele, reabra o mês na Pasta do mês.|', mes;
    END IF;
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END $fn$;

-- Movimento já não se altera (só o comprovante, que pode entrar depois do fechamento).
CREATE TRIGGER fin_movimentos_mes_fechado BEFORE INSERT OR DELETE ON fin_movimentos FOR EACH ROW EXECUTE FUNCTION fin_trava_mes('data_caixa');
CREATE TRIGGER fin_apropriacoes_mes_fechado BEFORE INSERT OR UPDATE OR DELETE ON fin_titulo_apropriacoes FOR EACH ROW EXECUTE FUNCTION fin_trava_mes('competencia');
