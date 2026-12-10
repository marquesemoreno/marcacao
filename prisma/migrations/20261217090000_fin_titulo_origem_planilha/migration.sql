-- 3d-2: conta em aberto importada por planilha guarda a origem PLANILHA (origem_id = "<lote>#<linha>").
ALTER TABLE "fin_titulos" DROP CONSTRAINT "fin_titulos_origem_check";
ALTER TABLE "fin_titulos" ADD CONSTRAINT "fin_titulos_origem_check" CHECK ("origem" IN ('CONECTA','NIBO','ERP','AGENDA','TISS','DOCUMENTO','RECORRENCIA','PACOTE','IMPOSTO','PLANILHA'));
