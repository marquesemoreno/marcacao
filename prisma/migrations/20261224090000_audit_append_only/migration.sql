-- Registro de auditoria só recebe linha nova (LGPD): quem acessou e quem mudou o quê não pode
-- ser alterado nem apagado, nem pelo app nem por engano no SQL Editor. Não muda linha existente.
-- A retenção diária e a exclusão do titular não passam por estas tabelas.
-- Se um dia for preciso apagar (retenção, ordem da ANPD), é por migration, com o motivo escrito.
CREATE FUNCTION audit_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'O registro de auditoria (%) não pode ser alterado nem apagado', TG_TABLE_NAME;
END $$;

CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON "audit_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_append_only();
CREATE TRIGGER patient_access_logs_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON "patient_access_logs"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_append_only();
