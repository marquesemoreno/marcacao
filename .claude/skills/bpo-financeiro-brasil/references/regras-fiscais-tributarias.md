# Regras fiscais e tributárias (Brasil)

> Números aqui são **referência para desenho e teste**, não fonte de alíquota em produção. Para o detalhe datado e com link para a lei, carregar as skills do OpenAccountants listadas no SKILL.md (§5). Alíquota, anexo, presunção e redutor vêm de **tabela versionada com data de vigência** (padrão já usado em `src/lib/fin/fiscal-tabelas.ts`: tabelas oficiais da RFB convertidas e conferidas no CI) ou do cadastro da entidade. Na dúvida, perguntar ao contador; nunca chutar.

## Regimes

| Regime | Quem | Como o sistema trata |
|---|---|---|
| **MEI** | faturamento até o teto do MEI | DAS fixo mensal → despesa fixa; sem destaque de tributo por nota |
| **Simples Nacional** | ME/EPP | DAS sobre a receita bruta: alíquota **efetiva** = (RBT12 × nominal − parcela a deduzir) ÷ RBT12, por **anexo** (I comércio, II indústria, III/IV/V serviços). **Fator R** = folha 12m ÷ RBT12; ≥ 28% leva vários serviços do Anexo V para o III. Recalcular todo mês (RBT12 muda) |
| **Lucro Presumido** | até o teto do regime | IRPJ/CSLL sobre **presunção** da receita (serviços em geral 32%; comércio 8%/12%; serviços hospitalares podem ter presunção reduzida se cumprirem requisitos) com IRPJ 15% + adicional 10% sobre o que passar do limite mensal/trimestral, CSLL 9%; PIS/Cofins **cumulativos**; ISS municipal |
| **Lucro Real** | obrigatórios ou optantes | IRPJ/CSLL sobre lucro contábil ajustado; PIS/Cofins **não cumulativos** com crédito (até a CBS substituir) |
| **PF (autônomo/profissional liberal)** | profissional sem PJ | **Carnê-leão** mensal sobre receita de PF menos despesas de **livro-caixa** — regime de **caixa**. Saúde: recibo pelo **Receita Saúde** (recibo eletrônico da RFB para profissionais de saúde PF) |

No sistema: `FinEntidade.regimeTributario` (SIMPLES | PRESUMIDO | REAL | PF_CARNE_LEAO). Tributo sobre receita → DRE seção **2 (Deduções)**; IRPJ/CSLL → seção **6**; DAS do Simples inteiro vai para a seção 2 (simplificação aceita no gerencial).

## Reforma Tributária (EC 132/2023 + LC 214/2025): IBS e CBS

- **IBS** (estados+municípios, substitui ICMS e ISS) e **CBS** (federal, substitui PIS/Cofins). IVA dual, **não cumulativo amplo**, cobrado "por fora", crédito do que foi pago na etapa anterior; split payment previsto.
- **Transição** (fonte: skill `brazil-vat`, lida em 11/2026; confirmar a vigência na data de uso):
  - **2026**: ano-teste — CBS 0,9% e IBS estadual 0,1% destacados; o pago compensa PIS/Cofins do período; **operações do Simples ficam fora do teste** (DAS normal).
  - **2027–2028**: CBS substitui PIS/Cofins; IBS 0,05% estadual + 0,05% municipal; IPI zerado (exceto Zona Franca). A **alíquota de referência da CBS para 2027 ainda não estava em lei** em nov/2026 (TCU calculou 11,3%) — não gravar como constante.
  - **2029–2032**: ICMS/ISS a 9/10, 8/10, 7/10 e 6/10 das alíquotas legais; **2033**: ICMS/ISS extintos.
  O sistema precisa calcular **os dois mundos ao mesmo tempo** durante a transição → tabela por data, nunca constante no código.
- **Documentos com grupo IBS/CBS** (Ato Conjunto RFB/CGIBS 4, via skill `brazil-einvoice`): NF-e/NFC-e desde **03/08/2026**; NFS-e comum desde **01/10/2026**; plataformas e alguns itens de serviço em 01/12/2026; **contribuinte do Simples a partir de 01/01/2027**. Leiaute vigente: documentação técnica da NFS-e nacional (gov.br/nfse) e notas técnicas do RTC — a correlação serviço × NBS × cClassTrib do anexo VIII ainda é **preliminar**.
- **Split payment** (LC 214 arts. 31–35): o banco/adquirente/Pix/boleto retém o IBS/CBS **no momento da liquidação** e repassa ao fisco; o fornecedor recebe o **líquido**. Não opera em 2026; previsto para o **2º semestre de 2027**. Impacto no Conecta: conciliação e caixa projetado passam a esperar o líquido; o tributo retido é quitação na conta-corrente fiscal, não despesa nova.
- **Redutores setoriais**: reduções de alíquota por classificação (ex.: serviços de saúde, educação e dispositivos médicos com redução de 60%; profissões intelectuais regulamentadas com 30%; alguns itens com 100%). A classificação vem do **cClassTrib** + **NBS** (serviços) / **NCM** (produtos) da nota. O repositório já confere isso: `GABARITO_SAUDE` em `fiscal-tabelas.ts` (consulta → NBS 123012100, cClassTrib 200029, redução 60%).
- **Simples Nacional** continua. A partir de **2027** a ME/EPP pode manter o IBS/CBS dentro do DAS ou **optar pelo regime regular de IBS/CBS** mantendo o resto do Simples — opção semestral (setembro para janeiro, março para julho; para o 1º semestre de 2027 a janela foi 01/09–30/10/2026). Quem fica com tudo no DAS transfere crédito limitado ao cliente PJ. Para a precificação isso muda o preço "efetivo" para cliente PJ (ver `motor-precificacao.md`); a escolha é do contador — o sistema só mostra os dois cenários. Detalhe: skill `br-simples-nacional`.

## ISS (até a extinção na transição)

Municipal, 2% a 5% conforme lista de serviços (LC 116) e lei do município; local de incidência em regra é o do prestador, com exceções. Sociedade de profissionais (uniprofissional) pode ter ISS fixo por profissional. Guardar alíquota **por entidade + item da lista**, não global.

## Documentos fiscais

| Documento | Quando | Observação para o sistema |
|---|---|---|
| **NFS-e** | prestação de serviço | Padrão nacional (emissor nacional / ADN) convive com padrões municipais. Ler XML: `lerNfses` em `fiscal-nota.ts`; conferir: `conferirNota` (código de serviço, alíquota, retenções, redutor) |
| **NF-e (modelo 55)** | venda de produto B2B, transporte de mercadoria | NCM + CFOP + CST/CSOSN; chave de 44 dígitos é a chave de idempotência |
| **NFC-e (modelo 65)** | varejo ao consumidor final | emissão em tempo real no PDV; contingência offline |
| **Recibo / Receita Saúde** | profissional de saúde PF | entra no livro-caixa por **data de recebimento** |

Retenções na fonte (IRRF, PIS/Cofins/CSLL retidos, ISS retido, INSS): reduzem o **caixa** recebido, não a receita bruta. Lançar a receita cheia e a retenção como tributo antecipado/compensável.

Emissão: integrar com emissor externo (ver `integracoes.md`); o Conecta guarda o rascunho, a chave e o XML autorizado. Nunca gerar número de nota localmente.

## Obrigações recorrentes (para o roteiro de fechamento)

DAS (Simples, dia 20), DARF de IRPJ/CSLL (Presumido trimestral), PIS/Cofins/DCTFWeb mensal, ISS municipal, FGTS/eSocial, carnê-leão (PF, último dia útil do mês seguinte). Cadastro em contas obrigatórias (`obrigatorias.ts`) com vencimento por entidade — **o contador confirma datas e valores**.
