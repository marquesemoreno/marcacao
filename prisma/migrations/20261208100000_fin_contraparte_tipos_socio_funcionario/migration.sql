-- 1f: tipos SOCIO e FUNCIONARIO na regra do banco (a 20261208090000 só trouxe os padrões).
ALTER TABLE "fin_contrapartes" DROP CONSTRAINT "fin_contrapartes_tipo_check";
ALTER TABLE "fin_contrapartes" ADD CONSTRAINT "fin_contrapartes_tipo_check" CHECK ("tipo" IN ('CLIENTE','CONVENIO','ADQUIRENTE','FORNECEDOR','PROFISSIONAL','ORGAO_PUBLICO','PACIENTE','SOCIO','FUNCIONARIO','OUTRO'));
