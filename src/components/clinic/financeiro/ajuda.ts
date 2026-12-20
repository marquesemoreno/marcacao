import type { SecaoFin } from "./secoes";

/** "Como funciona" de cada página do Financeiro: a documentação do que a página faz e de cada botão.
 * É a fonte única: o pop-up lê daqui. Mudou a tela, muda o texto no mesmo commit. */
export type AjudaPagina = { resumo: string; itens: { nome: string; texto: string }[]; regras: string[] };

/** Botões do topo, iguais em toda página. */
export const AJUDA_COMUM: AjudaPagina["itens"] = [
  { nome: "Ocultar valores", texto: "Borra todos os valores do Financeiro neste navegador, para mostrar a tela a alguém. Vale até clicar de novo." },
  { nome: "Buscar (atalho /)", texto: "Procura paciente, telefone ou conversa em todo o painel." },
];

/** Record completo: página nova no menu sem ajuda não compila. */
export const AJUDA_FIN: Record<SecaoFin | "aprovar", AjudaPagina> = {
  inicio: {
    resumo:
      "O painel do dia: o que precisa de atenção no financeiro e quanto vence nos próximos dias. Cada cartão leva à página onde o assunto se resolve. Só a gestão vê o financeiro.",
    itens: [
      { nome: "Caixa de entrada", texto: "Boletos e notas enviados que ainda não viraram conta: quantos esperam ser lançados e quantos esperam uma resposta." },
      { nome: "Aguardando aprovação", texto: "Contas que esperam a gestão aprovar. Abre a página Aprovar pagamentos. Sem escritório de BPO, a gestão lança e já aprova." },
      { nome: "Vencidas sem pagamento", texto: "Contas cujo vencimento passou sem pagamento registrado. Confira se já foram pagas e registre o pagamento." },
      { nome: "Banco a identificar", texto: "Aparece quando há valor do extrato sem dono. Abre a Conciliação para dizer de quem é." },
      { nome: "Faltou lançar este mês", texto: "Aparece quando uma conta obrigatória (aluguel, luz, contador…) ainda não foi lançada no mês. Abre Cadastros." },
      { nome: "Vencem hoje, Em até 3 dias, Em até 7 dias", texto: "Quanto vence em cada prazo, contando hoje. Abrem Contas a pagar." },
      { nome: "Vencimento neste mês e Total em aberto", texto: "O que vence no mês e tudo o que ainda não foi pago, de rascunho a agendada." },
      { nome: "Fluxo de caixa do mês e DRE do mês", texto: "Atalhos para os resultados do mês." },
      { nome: "Pasta do mês", texto: "Guarda as provas do fechamento do mês: extratos, guias, folha, relatórios do convênio. Escolha o mês no campo ao lado; a pasta abre no mês anterior, que é o que se fecha." },
      { nome: "Enviar arquivo", texto: "Guarda PDF, imagem, OFX, XML, CSV ou planilha, até 15 MB cada, na pasta do mês escolhido." },
      { nome: "Baixar e Apagar", texto: "Baixar abre o arquivo por um link que vale 5 minutos. Apagar pede confirmação, tira o arquivo do armazenamento de vez e fica no histórico." },
      { nome: "Fechar mês e Reabrir mês", texto: "Fechar trava o mês escolhido: nada com data de banco ou competência nele entra, sai ou muda. Quem fecha e reabre é o sócio do escritório (sem escritório, a gestão). Reabrir vale para o último mês fechado e pede o motivo, que fica no histórico. Tarefa do roteiro de fechamento em aberto não impede fechar: aparece um aviso." },
      { nome: "Baixar planilha do mês", texto: "Planilha (abre no Excel) com tudo o que entrou e saiu do banco no mês escolhido: data, banco, tipo, descrição, contato e CNPJ/CPF, nº do documento, conta do plano, centro de custo, valor, juros, multa, desconto e se bateu com o extrato. Pagamento rateado sai numa linha por conta." },
      { nome: "Baixar pacote do mês", texto: "Um arquivo .zip para mandar ao contador: a planilha de caixa, a planilha por competência (a parte das contas que cai no mês, como na DRE, com a situação de cada uma) e todos os arquivos da pasta do mês." },
    ],
    regras: [
      "Os números desta página são de contas a pagar. Contas a receber ficam na página Contas a receber.",
      "O mesmo arquivo não entra duas vezes na pasta do mesmo mês, mesmo com outro nome.",
      "Quem lança envia e apaga arquivos da pasta (o escritório, ou a gestão quando não há escritório). Todos que veem o financeiro baixam.",
      "Mês fechado não aceita pagamento, recebimento, estorno nem conta com competência nele; para mudar, reabra. Fecha-se um mês por vez, em ordem, depois que ele acabou, e só sem extrato por conciliar nem valor em Banco a identificar naquele mês.",
      "Na planilha para o contador o CPF sai só com os 2 últimos dígitos; o CNPJ sai completo. Valor positivo entrou, negativo saiu. Todos que veem o financeiro baixam, inclusive o contador.",
    ],
  },

  caixa: {
    resumo:
      "Mande a foto ou o PDF do boleto, ou o XML da nota fiscal. O sistema lê quem cobra, o valor e o vencimento, e a conta a pagar sai pronta para conferir.",
    itens: [
      { nome: "Enviar documento", texto: "Escolhe a foto, o PDF ou o XML. A linha digitável do boleto é conferida pelos dígitos; a IA só completa o resto (quem cobra, vencimento da conta de consumo)." },
      { nome: "Lançar conta", texto: "Abre a conta a pagar já preenchida com o que foi lido. Confira e lance." },
      { nome: "Pedir informação", texto: "Escreve uma pergunta sobre o documento (ex.: é de qual unidade?). Ele fica esperando informação até alguém responder." },
      { nome: "Responder", texto: "Aparece no documento que espera informação. A resposta fica junto do documento." },
      { nome: "Ler de novo", texto: "Pede uma nova leitura do arquivo." },
      { nome: "Descartar e Restaurar", texto: "Descartar tira o documento da fila, com o motivo (ex.: não é conta, já paga). Restaurar traz de volta." },
      { nome: "Ver também os tratados", texto: "Mostra também os documentos já lançados ou descartados." },
    ],
    regras: [
      "O mesmo arquivo ou o mesmo boleto não entra duas vezes.",
      "Nada vira conta sozinho: alguém confere e clica em Lançar conta.",
      "Os botões mudam com o papel de cada pessoa: quem só envia documentos não lança nem descarta.",
    ],
  },

  pagar: {
    resumo:
      "Todas as contas a pagar da empresa: lançar, dividir entre centros de custo, aprovar, pagar e acompanhar até o extrato do banco. Cada conta passa por etapas: Rascunho → Aguardando aprovação → Aprovado → Agendado → Pago → Conciliado.",
    itens: [
      { nome: "Nova conta a pagar", texto: "Abre o formulário: descrição, fornecedor, nº do documento, valor, emissão, vencimento, forma de pagamento, competência e rateio." },
      { nome: "Importar planilha", texto: "Traz várias contas em aberto de uma planilha CSV (Baixar modelo mostra as colunas). A tela mostra o que entra, o que já foi lançado e o que tem erro, linha por linha; só grava ao clicar em Importar. Cada conta passa pela alçada, como a digitada: aprova sozinha ou vai para a gestão aprovar. Também aceita o Excel de contas em aberto baixado do Nibo: ligue cada categoria a uma conta do plano (fica salvo para as próximas) e confira. O Excel de contas já pagas traz o histórico: ligue também cada banco a uma conta bancária, confira os totais por mês e por conta, e elas entram já pagas, sem aprovação." },
      { nome: "No mês e Anual (IPTU, seguro, licença)", texto: "Competência: o mês em que a despesa entra na DRE. Anual divide o valor pelos meses (o IPTU entra 1/12 por mês), pago à vista ou não." },
      { nome: "Rateio", texto: "Divide a conta entre contas do plano e centros de custo, por percentual ou valor; os centavos sempre fecham. A conta do plano pode vir sugerida pelas palavras-chave: clique em “usar”." },
      { nome: "Paga por (reembolsar a)", texto: "Quando um sócio ou funcionário pagou do próprio bolso. A conta fica marcada “reembolsar a …” e aparece no filtro Reembolsos." },
      { nome: "Cartão", texto: "Compra no cartão de crédito da empresa: o vencimento passa a ser o da fatura, calculado pelo dia de fechamento, e fica travado." },
      { nome: "Repetir todo mês", texto: "Cria uma conta por mês até o mês escolhido (aluguel, internet…)." },
      { nome: "Esta conta já foi paga", texto: "Lança, aprova e registra o pagamento de uma vez: de qual conta saiu, a data e o valor pago. Não vale para compra no cartão." },
      { nome: "Lançar em rascunho", texto: "Grava a conta como rascunho. Depois, Enviar segue para aprovação; para a gestão, o botão já se chama Aprovar." },
      { nome: "Filtros (Todas, Aprovado, Conciliado, Reembolsos…)", texto: "Mostram só as contas daquela etapa." },
      { nome: "Editar e Corrigir", texto: "Mudam a conta em rascunho ou rejeitada." },
      { nome: "Aprovar e Rejeitar", texto: "Para quem aprova. Rejeitar pede o motivo e devolve a conta ao escritório." },
      { nome: "Marcar como agendado e Desagendar", texto: "Registram que o pagamento foi (ou deixou de estar) agendado no banco." },
      { nome: "Caixinha de seleção e Pagar contas selecionadas", texto: "Paga uma ou várias contas aprovadas de uma vez: conta de onde sai o dinheiro, data, valor pago, desconto, juros e multa. Pagar menos que o total deixa “falta R$ …”." },
      { nome: "Faturas do cartão › Pagar fatura", texto: "Abre o pagamento com todas as compras da fatura e a conta que paga o cartão." },
      { nome: "Estornar pagamento", texto: "Desfaz o pagamento, com o motivo. O estorno fica registrado no histórico." },
      { nome: "anexar comprovante", texto: "Guarda o comprovante do pagamento junto da conta." },
      { nome: "Cancelar", texto: "Cancela a conta, com o motivo." },
      { nome: "Repetições › Parar repetição", texto: "Cancela as contas futuras da série que ainda não foram pagas." },
      { nome: "Alçada de aprovação", texto: "Até quanto o sistema aprova sozinho (com a opção “só fornecedor já aprovado antes”) e acima de quanto a aprovação pede o código do app de verificação. Salvar alçada grava." },
      { nome: "Auditoria dos lançamentos", texto: "Lista o que está errado ou esquecido: vencida sem pagamento, baixa faltando no débito automático ou cartão, conta em grupo errado, paga em parte, valor fora da média e sem centro de custo. Corrija antes de fechar o mês." },
    ],
    regras: [
      "Conta com pagamento não se cancela: estorne o pagamento antes.",
      "Sem escritório de BPO, a gestão lança e já aprova.",
      "Conciliado quer dizer que o pagamento bateu com o extrato do banco.",
      "Na importação, conta já lançada (mesmo contato, vencimento, valor e nº do documento) fica de fora, e o contato precisa estar cadastrado (importe os contatos em Cadastros antes). Até 200 contas por planilha.",
      "No Excel do Nibo são até 1.000 contas: contato e centro de custo que faltam são criados, fornecedor ou cliente avulso entra sem contato, conta dividida em várias categorias vira uma conta com rateio, e importar o mesmo arquivo de novo não duplica (nem traz de volta conta cancelada aqui). Histórico: só entra o que é anterior à data do saldo inicial da conta bancária (dali em diante vale o extrato), fora de mês fechado e em categoria que não vem do sistema da clínica; não mexe no saldo do banco. Anexos e transferências entre contas não vêm.",
      "Mês fechado: conta nova com competência nele entra no primeiro mês aberto, marcada como ajuste. Aprovar ou cancelar conta que tem parte num mês fechado, e pagar ou estornar com data nele, só depois de reabrir o mês.",
    ],
  },

  receber: {
    resumo:
      "Receitas que o sistema da clínica não traz: aluguel de sala, venda, repasse. A conta já nasce aprovada (“A receber”) e entra na DRE pela competência.",
    itens: [
      { nome: "Nova conta a receber", texto: "Abre o formulário: descrição, cliente, valor, vencimento, forma (Pix por padrão), competência e rateio. Só aparecem contas de receita do plano que não vêm do sistema da clínica." },
      { nome: "Importar planilha", texto: "Traz várias contas a receber de uma planilha CSV (Baixar modelo mostra as colunas). A tela mostra o que entra, o que já foi lançado e o que tem erro, linha por linha; só grava ao clicar em Importar. A conta entra como a receber. Também aceita o Excel de contas em aberto baixado do Nibo: ligue cada categoria a uma conta do plano (fica salvo para as próximas) e confira. O Excel de contas já recebidas traz o histórico: ligue também cada banco a uma conta bancária, confira os totais por mês e por conta, e elas entram já recebidas, sem aprovação." },
      { nome: "Repetir todo mês", texto: "Cria uma conta a receber por mês até o mês escolhido." },
      { nome: "Lançar a receber", texto: "Grava a conta, já pronta para receber." },
      { nome: "Filtros (Todas, A receber…)", texto: "Mostram só as contas daquela etapa." },
      { nome: "Caixinha de seleção e Receber contas selecionadas", texto: "Registra o que entrou: conta onde entrou, data, valor recebido, desconto, juros e multa. Receber menos que o total deixa “falta R$ …”." },
      { nome: "Editar", texto: "Corrige a conta enquanto nada foi recebido." },
      { nome: "Cancelar", texto: "Cancela a conta, com o motivo, enquanto nada foi recebido." },
      { nome: "Estornar recebimento", texto: "Desfaz o recebimento, com o motivo. O estorno fica registrado no histórico." },
      { nome: "anexar comprovante", texto: "Guarda o comprovante do recebimento junto da conta." },
      { nome: "Cobrar hoje", texto: "Mostra as contas em aberto que chegaram a um passo da régua de cobrança, com a mensagem pronta e o valor que falta." },
      { nome: "Cobrar no WhatsApp", texto: "Abre o WhatsApp de quem está cobrando, com a mensagem escrita (dá para mudar o texto antes de enviar), e registra o passo." },
      { nome: "Cobrar por e-mail", texto: "Mostra a mensagem, pede confirmação e envia pelo e-mail da plataforma, com o nome da clínica e o WhatsApp ou telefone dela no fim." },
      { nome: "Copiar Pix", texto: "Copia o Pix copia e cola com o valor que falta, para colar onde quiser. Aparece quando a chave Pix está em Cadastros." },
      { nome: "Pular", texto: "Registra o passo sem cobrar: a conta sai da fila até o próximo passo." },
    ],
    regras: [
      "Receita que já vem do sistema da clínica não se lança aqui: contaria em dobro.",
      "Conta com recebimento não se edita nem se cancela: estorne o recebimento antes.",
      "Juros e multa recebidos entram na DRE como receita financeira; desconto concedido, como despesa.",
      "A entrada no extrato do banco pode virar o recebimento direto na Conciliação.",
      "Na importação, conta já lançada (mesmo contato, vencimento, valor e nº do documento) fica de fora, e o contato precisa estar cadastrado (importe os contatos em Cadastros antes). Até 200 contas por planilha.",
      "No Excel do Nibo são até 1.000 contas: contato e centro de custo que faltam são criados, fornecedor ou cliente avulso entra sem contato, conta dividida em várias categorias vira uma conta com rateio, e importar o mesmo arquivo de novo não duplica (nem traz de volta conta cancelada aqui). Histórico: só entra o que é anterior à data do saldo inicial da conta bancária (dali em diante vale o extrato), fora de mês fechado e em categoria que não vem do sistema da clínica; não mexe no saldo do banco. Anexos e transferências entre contas não vêm.",
      "Mês fechado: conta nova com competência nele entra no primeiro mês aberto, marcada como ajuste. Aprovar ou cancelar conta que tem parte num mês fechado, e pagar ou estornar com data nele, só depois de reabrir o mês.",
      "Régua de cobrança: 3 dias antes do vencimento (lembrete) e 1, 7 e 15 dias depois. Vencimento no sábado ou domingo conta a partir da segunda. Só aparece o passo mais recente que chegou; os anteriores ficam para trás. Conta recebida toda sai da fila.",
      "Nada sai sozinho: cada cobrança é um clique de quem cobra e fica registrada na linha da conta (cobrada 2× · última em…). Duas pessoas não cobram o mesmo passo.",
      "Com a chave Pix cadastrada, a mensagem termina com o copia e cola do valor que falta, sem juros nem multa. O sistema não sabe sozinho que o Pix foi pago: registre o recebimento ou use a Conciliação.",
    ],
  },

  aprovar: {
    resumo:
      "Contas que o escritório lançou e esperam a gestão aprovar. Confira quem recebe, quanto, quando vence, a competência e o rateio antes de aprovar. Funciona bem no celular.",
    itens: [
      { nome: "Aprovar", texto: "Aprova a conta, que segue para pagamento. Acima do limite de segurança, pede o código do app de verificação." },
      { nome: "Rejeitar", texto: "Pede o motivo e devolve a conta ao escritório para corrigir." },
      { nome: "Aprovar todos", texto: "Aprova todas as contas da lista de uma vez, depois de confirmar a quantidade e o total." },
    ],
    regras: [
      "Abaixo da alçada (Contas a pagar › Alçada de aprovação), o sistema aprova sozinho e a conta nem chega aqui.",
      "Sem escritório de BPO, a gestão lança e já aprova; esta página fica vazia.",
    ],
  },

  conciliacao: {
    resumo:
      "Confere o extrato do banco com o que foi lançado no Conecta, linha a linha, até a diferença dar zero. Cada linha do extrato vira (ou se liga a) um pagamento, um recebimento, uma tarifa ou um ajuste.",
    itens: [
      { nome: "Conta bancária", texto: "Escolhe de qual conta é o extrato." },
      { nome: "Importar extrato (OFX)", texto: "Envia o arquivo OFX baixado do internet banking (até 3 MB). Reimportar um período que já entrou só traz as linhas novas." },
      { nome: "Saldo no banco, Saldo no Conecta e Diferença", texto: "A prova da conciliação: com diferença zero, o Conecta bate com o banco." },
      { nome: "Dia a dia", texto: "O saldo no fim de cada dia com movimento, banco × Conecta, no período do último extrato. Marca o dia em que a diferença começou e mostra o que entrou nele sem par: linha do extrato sem lançamento ou lançamento sem extrato." },
      { nome: "Confirmar (sugestão)", texto: "Cada linha pode vir com uma sugestão: pagamento ou recebimento já lançado, conta a pagar ou a receber em aberto, ou uma regra. “forte” é quase certo; “confira” pede um olhar. Confirmar liga a linha e já registra o pagamento ou recebimento se faltava." },
      { nome: "Confirmar sugestões fortes", texto: "Confirma de uma vez todas as sugestões fortes da lista." },
      { nome: "Casar com… e Casar", texto: "Liga a linha à mão a um lançamento de mesmo valor ou a uma conta em aberto: saída só com conta a pagar, entrada só com conta a receber." },
      { nome: "Despesa…", texto: "Saída sem conta lançada: lança a despesa (conta do plano, centro, fornecedor) e já concilia. Dá para marcar “Criar regra” para as próximas iguais." },
      { nome: "Tarifa, Saída avulsa e Entrada avulsa", texto: "Lança a linha como tarifa do banco ou ajuste, com uma descrição, e já concilia." },
      { nome: "Banco a identificar", texto: "Não sabe de quem é? A linha vai para uma conta à parte e a conciliação segue. Lá, depois, ela vira o pagamento ou o recebimento de uma conta, ou um ajuste." },
      { nome: "Transferência…", texto: "A linha é dinheiro indo para outra conta da empresa (ou vindo dela): escolha a conta e a linha já fica conciliada. No extrato da outra conta, o outro lado aparece como sugestão: confirme, não lance de novo." },
      { nome: "Nova transferência", texto: "Passa dinheiro de uma conta própria para outra, como do banco para o caixinha: sai de uma e entra na outra. Em “Últimas transferências”, Estornar desfaz os dois lados." },
      { nome: "Ignorar", texto: "Deixa a linha de fora, com o motivo (ex.: lançada duas vezes pelo banco)." },
      { nome: "Bloquear saldo", texto: "Depois da diferença zero, trava a conta até a data escolhida: nada entra, sai ou é desconciliado até lá." },
      { nome: "Liberar por algumas horas e Desbloquear", texto: "Abre a conta bloqueada por 1 a 24 horas, com motivo no histórico, ou tira o bloqueio." },
      { nome: "Regras automáticas", texto: "Regras do tipo “quando a descrição contém…” (ou valor, ou CNPJ/CPF) que viram despesa, tarifa ou linha ignorada. Nova regra, editar, Ligar/Desligar, mudar a ordem (Subir/Descer) e Apagar. A primeira regra que bate vira a sugestão." },
      { nome: "Conciliadas e ignoradas", texto: "O que já foi resolvido. Desfazer devolve a linha à fila (o pagamento continua lançado); Voltar para a fila desfaz o Ignorar." },
    ],
    regras: [
      "A sugestão nunca concilia sozinha: alguém confirma.",
      "Entrada no banco não paga conta a pagar; saída não recebe conta a receber; o valor nunca passa do que falta.",
      "Transferência entre contas não entra na DRE nem no caixa do mês; a já conciliada só se estorna depois de desfazer a conciliação.",
      "Conta bloqueada não aceita lançamento nem desconciliação até a data do bloqueio.",
    ],
  },

  fluxo: {
    resumo:
      "O dinheiro do mês: quanto foi lançado, recebido e pago no sistema da clínica, o caixa em margem de contribuição, as próximas 13 semanas e os vencidos por idade.",
    itens: [
      { nome: "Mês e Ver", texto: "Escolhe o mês da tela." },
      { nome: "A receber e A pagar", texto: "Lançado no mês (títulos emitidos no mês), recebido ou pago no mês (baixas do mês, de títulos de qualquer mês) e o vencido em aberto. Lançado e recebido não precisam bater." },
      { nome: "Caixa do mês em margem de contribuição", texto: "O dinheiro que de fato entrou e saiu, pela conta do plano: recebimentos, gastos variáveis, margem, gastos fixos, financeiro e impostos, e o resultado de caixa. Clique num degrau para ver os lançamentos." },
      { nome: "Próximas 13 semanas", texto: "O que vence a receber e a pagar, semana a semana, com o acumulado e o pior momento." },
      { nome: "Caixa dia a dia", texto: "Quanto entrou e saiu em cada dia nos bancos lançados no Conecta (baixas, tarifas e extrato), sem transferência entre contas, e a média por dia da semana. Clínica sem extrato no mês aparece como \"ainda não medido\"." },
      { nome: "Prazo médio real", texto: "Nos últimos 90 dias, quantos dias a clínica levou da emissão à quitação, para pagar e para receber, e quanto foi antes ou depois do vencimento. A média pesa pelo valor. Receber inclui os lotes de convênio (do fechamento ao pagamento); particular fica de fora porque o sistema da clínica não manda a data do pagamento. Com menos de 3 quitações aparece \"poucos dados\". O ciclo mostra se a clínica paga antes de receber." },
      { nome: "Vencidos por idade", texto: "Títulos em aberto que já venceram, em faixas de 1–30 até mais de 180 dias." },
      { nome: "Por plano de contas", texto: "Receitas e despesas do mês agrupadas pelo plano de contas." },
    ],
    regras: [
      "Os números vêm do sistema da clínica (ERP); a data da última baixa e do último movimento aparece no topo.",
      "Transferência entre contas não entra no caixa do mês.",
      "As 13 semanas não incluem o saldo do banco nem o que já venceu; título parcelado entra no vencimento da próxima parcela em aberto.",
    ],
  },

  dre: {
    resumo:
      "O resultado do mês (receitas, custos, despesas e lucro) pelo plano de contas padrão, somando o sistema da clínica e as contas lançadas no Conecta pela competência.",
    itens: [
      { nome: "Um mês e Comparar meses", texto: "Um mês mostra a DRE do mês escolhido; Comparar meses põe 3, 6 ou 12 meses lado a lado, com a variação do último mês, ou o mês ao lado do mesmo mês do ano anterior (sazonalidade). Sem lançamento no ano anterior aparece \"sem dado\", não queda." },
      { nome: "Curva ABC", texto: "Os gastos de 1, 3 ou 12 meses do maior para o menor. A são as contas que somam os primeiros 80% do gasto — é onde cortar faz diferença; B vai até 95%; C é o resto. Por fornecedor entram só as contas lançadas no Conecta, porque o sistema da clínica manda o total por conta, sem o fornecedor." },
      { nome: "Mês e Ver", texto: "Escolhe o mês da tela." },
      { nome: "Classificar agora", texto: "Aparece quando alguma conta do sistema da clínica ainda não foi ligada ao plano padrão; o valor dela fica fora do resultado até classificar." },
      { nome: "Ver DRE arbitrada e Ver só o lançado", texto: "A arbitrada soma, pelo valor médio, as contas obrigatórias que ainda não foram lançadas no mês; só o lançado mostra apenas o que existe." },
      { nome: "Palavra do analista", texto: "Resumo do mês em texto (lucro, ponto de equilíbrio), escrito a partir dos números da tela. Confira antes de mandar ao cliente." },
      { nome: "Metas por conta", texto: "Dentro de Metas: escolha uma conta do plano e um valor em R$, para todo mês ou só este. Conta de receita é meta para alcançar; as outras são teto. A conta soma as de baixo dela (4.2 inclui 4.2.01)." },
      { nome: "Indicadores do mês", texto: "Lucro do dono (resultado + pró-labore), custo com gente (repasse médico + pessoal sobre a receita), custo direto e margem EBITDA, com o mês anterior embaixo. Sem receita no mês aparece \"—\"." },
      { nome: "Duas leituras do mesmo mês", texto: "Gerencial (variável × fixo, para decidir) e Contábil (como o contador e o banco leem: lucro bruto, EBITDA, LAIR)." },
      { nome: "Definir metas e Mudar metas", texto: "Metas de faturamento, resultado e teto de gastos, padrão (todo mês) ou só deste mês. Mostra o ponto de equilíbrio e a folga." },
      { nome: "IRPJ e CSLL pelo Lucro Presumido", texto: "Simulação do trimestre pela atividade escolhida. Quem fecha o valor da guia é o contador." },
      { nome: "Classificar contas e Salvar", texto: "Liga cada conta do plano do sistema da clínica a uma conta do plano padrão. Feito uma vez, vale para todos os meses." },
    ],
    regras: [
      "O mês das contas do sistema da clínica vem da emissão do título, que pode não ser a competência exata.",
      "Investimentos, empréstimos, lucros, aportes e transferências ficam fora do resultado.",
    ],
  },

  cruzamento: {
    resumo:
      "Confere, no mesmo mês, o que foi faturado no sistema da clínica (guias por convênio), as notas fiscais emitidas e o dinheiro que entrou no banco.",
    itens: [
      { nome: "Mês e Ver", texto: "Escolhe o mês da tela." },
      { nome: "Faturado, Notas emitidas e Entrou no banco", texto: "Os três totais do mês, lado a lado." },
      { nome: "O que conferir", texto: "Lista o que não fecha: atendimentos sem nota e faturamento de convênio sem nota emitida. Os atalhos levam a Notas fiscais e à Conciliação." },
      { nome: "Tabela por convênio", texto: "Faturado, nota emitida, sem nota, entrou no banco e não entrou, convênio a convênio." },
    ],
    regras: [
      "Convênio costuma pagar no mês seguinte: “não entrou” ainda não é calote.",
      "A nota de convênio é ligada pelo nome do tomador; a entrada no banco, pelo nome do convênio na descrição do extrato.",
      "No particular, a nota de pessoa física não guarda o paciente: só o total fecha.",
    ],
  },

  convenios: {
    resumo:
      "Mostra, convênio a convênio, o dinheiro que deveria ter entrado e não entrou: lote vencido sem pagamento, glosa e guia que nunca foi para um lote.",
    itens: [
      { nome: "Atrasado", texto: "Saldo dos lotes vencidos e não pagos, por idade: 1–30, 31–60, 61–90 e mais de 90 dias depois do vencimento." },
      { nome: "Glosa e pago a menos", texto: "Nos lotes já pagos: a glosa que a clínica lançou e o que veio a menos sem glosa lançada (provável glosa)." },
      { nome: "Guias não enviadas", texto: "Guias de convênio com valor que estão sem lote há mais de 45 dias. As mais novas aparecem como aguardando o fechamento." },
      { nome: "Chegou e ficou sem guia", texto: "Paciente de convênio com a chegada registrada e nenhuma guia dele de 3 dias antes a 7 depois." },
    ],
    regras: [
      "O atraso conta do vencimento do lote no sistema da clínica; o prazo do contrato não está cadastrado lá.",
      "Lê os últimos 2 anos de lotes. Lote antigo sem pagamento pode ser dívida real ou pagamento que não foi baixado no lote: confira com a faturista.",
      "SUS pode ser faturado por outro caminho (BPA) e aparecer como guia sem lote.",
      "Chegou sem guia só aparece quando a recepção registra a chegada.",
    ],
  },

  precificacao: {
    resumo:
      "Quanto sobra de cada procedimento, em cada tabela (particular ou convênio), depois de impostos, repasse, insumos e o custo do tempo de sala, e o menor preço que dá a margem-alvo.",
    itens: [
      { nome: "De onde vêm os custos", texto: "Impostos e deduções (% do preço, pela DRE do mês anterior), custos fixos do mês e o custo do minuto de sala (os fixos divididos pelas horas em que as salas ficam abertas)." },
      { nome: "Novo procedimento", texto: "Cadastra o procedimento: nome, tempo de sala (min), insumos (R$), margem-alvo (%), repasse ao médico (% do preço e/ou valor fixo) e o preço em cada tabela." },
      { nome: "+ outra tabela e Tirar", texto: "Acrescentam ou tiram um preço (Particular ou o nome do convênio)." },
      { nome: "Editar", texto: "Muda o procedimento e os preços." },
      { nome: "Tabela de procedimentos", texto: "Por tabela: preço, impostos, repasse, insumos, sala, o que sobra e a margem de contribuição. “abaixo do mínimo” avisa preço que não paga a margem-alvo." },
    ],
    regras: [
      "Sala ociosa encarece cada procedimento: o custo da sala divide os fixos pelo tempo aberto.",
      "Repasse e insumos vêm da ficha de cada procedimento.",
      "Comece pelos procedimentos que mais aparecem na agenda.",
    ],
  },

  balanco: {
    resumo:
      "O que a empresa tem e o que deve hoje (balanço gerencial): bancos, contas a receber e a pagar, imobilizado depreciado e as linhas que o sistema não sabe. O patrimônio líquido fecha a diferença.",
    itens: [
      { nome: "Ativo e Passivo + patrimônio líquido", texto: "Saldo dos bancos no Conecta, contas a receber e a pagar do sistema da clínica, contas a pagar aprovadas no Conecta, o imobilizado e as linhas informadas." },
      { nome: "Novo bem", texto: "Cadastra um bem do imobilizado: descrição, categoria, valor, data da compra, vida útil (meses), valor residual e, se for o caso, a data em que foi vendido ou descartado." },
      { nome: "Nova linha", texto: "Informa o que o sistema não sabe: empréstimos, financiamentos, impostos parcelados, estoque, capital social. Grupo, descrição e saldo." },
      { nome: "Editar e Apagar", texto: "Mudam ou tiram um bem ou uma linha informada." },
    ],
    regras: [
      "Depreciação linear, a partir do mês seguinte à compra, até o valor residual.",
      "Atualize o saldo das linhas informadas no fechamento de cada mês.",
    ],
  },

  notas: {
    resumo:
      "Confere as notas fiscais de serviço emitidas, nota a nota, pela tabela oficial da data de cada uma: grupo IBS/CBS, CST, classificação tributária e valores recalculados.",
    itens: [
      { nome: "Enviar XML das notas", texto: "Envia os XMLs das NFS-e (padrão nacional). Pode mandar vários de uma vez." },
      { nome: "Resumo", texto: "Quantas notas foram lidas, quantas têm erro ou risco, quantas saíram sem o grupo IBS/CBS e quanto foi pago a mais pela classificação." },
      { nome: "Tabela de notas", texto: "Nota, tomador, serviço, valor, CBS + IBS e a situação: o achado explicado em português ou “✓ Sem achado”." },
    ],
    regras: [
      "CPF e nome do paciente não são guardados.",
      "Serviço de saúde tem 60% de redução (200029); nota com outra classificação paga imposto a mais.",
      "Fora do Simples, a nota de 2026 já deve trazer o grupo IBS/CBS.",
    ],
  },

  fiscal: {
    resumo:
      "A ficha fiscal de cada serviço da clínica pela reforma tributária: código NBS, item da lista do ISS e classificação tributária (cClassTrib). Ficha errada faz a clínica pagar a mais ou correr risco de autuação.",
    itens: [
      { nome: "Resumo", texto: "Quantos serviços estão conferidos sem problema, pagando a mais, com risco de autuação, com outros ajustes e sem ficha." },
      { nome: "NBS, Item do ISS e cClassTrib", texto: "Os três campos de cada serviço. A sugestão aparece embaixo, com o motivo (ex.: nome parece consulta / clínica médica)." },
      { nome: "Usar sugestões", texto: "Preenche na tela, de uma vez, as fichas vazias com as sugestões. Ainda é preciso clicar em Salvar e marcar conferido." },
      { nome: "Salvar e marcar conferido", texto: "Grava as fichas e marca como conferidas." },
    ],
    regras: [
      "Serviço de saúde tem 60% de redução (cClassTrib 200029); cadastrado com outro código, a clínica paga a mais.",
      "Os serviços vêm do cadastro de procedimentos da clínica.",
      "A sugestão é um ponto de partida: confirme com o contador.",
    ],
  },

  cadastros: {
    resumo:
      "A base do financeiro: regime tributário, centros de custo, contas bancárias, contrapartes, plano de contas, rateio padrão e contas obrigatórias. O que se cadastra aqui aparece pronto nas outras páginas.",
    itens: [
      { nome: "Regime tributário", texto: "Define o cálculo de IRPJ/CSLL na DRE e a conferência das notas fiscais. Confirme com o contador." },
      { nome: "Centros de custo › Novo centro, + dentro, Renomear, Desativar", texto: "Árvore empresa → filial → setor; o total de uma filial soma os setores. Centro não se apaga, fica inativo." },
      { nome: "Filiais com CNPJ próprio › Nova filial", texto: "Aparece com escritório de BPO ou quando já há filial: cada filial com CNPJ tem banco e fechamento próprios e usa o plano de contas da matriz." },
      { nome: "Contas bancárias e caixas › Nova conta", texto: "Conta corrente, poupança, caixa físico, maquininha, aplicação ou cartão de crédito. Cada uma vira um extrato a conciliar; o saldo inicial é o da data em que o controle começa. Conta corrente pode ter limite e taxa do cheque especial; cartão tem dia de fechamento, de vencimento e a conta que paga." },
      { nome: "Chave Pix para receber", texto: "A chave que vai nas cobranças: CNPJ, celular, e-mail ou chave aleatória (CPF não). Trocar pede o código do app de verificação e fica registrado. Confira o nome que aparece no banco antes de cobrar." },
      { nome: "Contrapartes › Nova contraparte", texto: "Fornecedores, convênios, clientes, órgãos públicos, sócios e funcionários. Conta e centro padrão já vêm preenchidos na conta a pagar." },
      { nome: "Contrapartes › Importar planilha", texto: "Traz vários contatos de uma vez de uma planilha CSV (Baixar modelo mostra as colunas: nome, tipo, CNPJ/CPF, e-mail, telefone). A tela mostra o que entra, o que já está cadastrado e o que tem erro, linha por linha; só grava ao clicar em Importar." },
      { nome: "Papéis das contas do plano", texto: "Dizem às automações (imposto do mês, retenções, tarifas) qual conta usar. Papel sem conta deixa a automação daquele item parada." },
      { nome: "Plano de contas › Nova conta e Editar", texto: "Contas em grupos que montam a DRE: crie contas dentro dos grupos, ajuste nomes e palavras-chave, desative a que não usa." },
      { nome: "Rateio padrão por conta", texto: "Ex.: energia 70% Filial Centro e 30% Filial Sul. Ao escolher a conta numa conta a pagar, as linhas vêm prontas. + Rateio padrão cria; Remover tira." },
      { nome: "Contas obrigatórias › Nova conta obrigatória", texto: "O que todo mês tem de aparecer, com o valor médio. Se faltar, o Início avisa e a DRE pode ser vista arbitrada." },
      { nome: "Editar", texto: "Muda o cadastro escolhido." },
    ],
    regras: [
      "CPF de contraparte fica cifrado: na tela aparecem só os 2 últimos dígitos.",
      "Na importação, quem já está cadastrado (mesmo CNPJ/CPF, ou mesmo nome quando não há documento) fica de fora, e tipo vazio vira Fornecedor. Até 2.000 linhas por planilha.",
      "Os códigos do plano não mudam; conta desativada continua nos relatórios. Conta com lançamento não muda de grupo nem de tipo de fluxo.",
      "Com escritório de BPO, o escritório pode travar os cadastros para a gestão.",
    ],
  },
};
