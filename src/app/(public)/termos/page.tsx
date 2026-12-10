import type { ReactNode } from "react";

export const metadata = {
  title: "Termos de Uso | Conecta Saúde",
  description: "Regras de uso do Conecta Saúde, o CRM com WhatsApp e IA para clínicas.",
};

const UPDATED = "10 de dezembro de 2026";

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold text-slate-900">
        {n}. {title}
      </h2>
      <div className="mt-2 flex flex-col gap-2">{children}</div>
    </section>
  );
}

const ext = { className: "underline", target: "_blank", rel: "noreferrer" } as const;

export default function TermsPage() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">Termos de Uso</h1>
      <p className="mt-2 text-sm text-slate-500">Conecta Saúde · TIVDC Tecnologia da Informação · Última atualização: {UPDATED}</p>

      <div className="mt-8 flex flex-col gap-6 text-sm leading-relaxed text-slate-600">
        <Section n={1} title="O que é o Conecta Saúde">
          <p>
            O Conecta Saúde é um sistema on-line de gestão de relacionamento (CRM) para clínicas médicas, oferecido pela
            TIVDC Tecnologia da Informação (&quot;TIVDC&quot;). Ele reúne o atendimento pelo WhatsApp e pelo Instagram, a
            agenda e a recepção, confirmações e lembretes de consulta, campanhas para pacientes, relatórios, o
            acompanhamento das campanhas de anúncio da clínica e o financeiro.
          </p>
          <p>
            Estes termos valem para as clínicas que contratam o sistema e para as pessoas que o usam em nome delas
            (&quot;usuários&quot;). O contrato comercial assinado com cada clínica prevalece sobre estes termos no que
            for diferente.
          </p>
        </Section>

        <Section n={2} title="A TIVDC não presta serviço de saúde">
          <p>
            O Conecta Saúde é uma ferramenta de gestão e comunicação. Diagnóstico, tratamento, orientação clínica,
            prontuário médico e a relação com o paciente são de responsabilidade exclusiva da clínica e dos seus
            profissionais. Os recursos de inteligência artificial apenas organizam e sugerem mensagens e têm travas para
            não dar diagnóstico, indicar remédio nem prometer resultado; a clínica continua responsável pelo que é enviado
            em seu nome.
          </p>
        </Section>

        <Section n={3} title="Contratação, planos e pagamento">
          <ul className="list-disc space-y-1 pl-5">
            <li>O sistema é contratado por clínica, com mensalidade fixa conforme o plano escolhido, sem cobrança por usuário.</li>
            <li>A implantação (configuração, ligação com o sistema da clínica, site, anúncios e demais serviços) é orçada e cobrada à parte.</li>
            <li>
              Custos de terceiros por uso — mensagens cobradas pela Meta na API oficial do WhatsApp, SMS, e-mail e o
              investimento em anúncios — são pagos pela clínica conforme o consumo, diretamente ao fornecedor ou por
              repasse, como combinado.
            </li>
            <li>Atraso no pagamento pode levar à suspensão do acesso, depois de aviso prévio.</li>
          </ul>
        </Section>

        <Section n={4} title="Contas e acesso">
          <ul className="list-disc space-y-1 pl-5">
            <li>Cada usuário tem login próprio e intransferível. Senhas não devem ser compartilhadas.</li>
            <li>A gestão da clínica define quem tem acesso e com qual função (gestão, recepção, médico) e deve remover quem sair da equipe.</li>
            <li>A clínica responde pelos atos praticados com os logins da sua equipe e deve avisar a TIVDC de qualquer uso indevido.</li>
          </ul>
        </Section>

        <Section n={5} title="Responsabilidades da clínica">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Ter base legal (LGPD) para tratar os dados dos seus pacientes no sistema e obter os consentimentos
              necessários, inclusive para mensagens de marketing.
            </li>
            <li>
              Seguir as regras de publicidade médica do Conselho Federal de Medicina e informar o diretor técnico (nome e
              CRM) nas peças de divulgação.
            </li>
            <li>
              Respeitar as políticas das plataformas conectadas, como a Política Comercial e os limites de envio do
              WhatsApp, as políticas do Instagram e da Meta e as políticas de publicidade do Google Ads.
            </li>
            <li>Não usar o sistema para spam, para enviar conteúdo ilegal, enganoso ou ofensivo, nem para fins diferentes da gestão da clínica.</li>
            <li>Conferir as informações que vão aos pacientes (horários, valores, preparo de exames).</li>
          </ul>
        </Section>

        <Section n={6} title="Integrações com terceiros">
          <p>
            O sistema pode se conectar ao WhatsApp, ao Instagram, à Meta Ads, ao Google Ads, ao sistema de agenda da
            clínica e a serviços de SMS e e-mail. A conexão é feita pela própria clínica, com as contas dela, e pode ser
            desfeita a qualquer momento. Cada serviço tem os seus próprios termos, e a TIVDC não responde por bloqueios,
            mudanças de regra, cobranças ou indisponibilidades desses terceiros — por exemplo, um número de WhatsApp
            restringido pela Meta por volume ou denúncias.
          </p>
          <p>
            Nas contas de anúncio, o sistema apenas lê métricas de campanha e envia às plataformas o identificador do
            clique de quem agendou, como explicado na{" "}
            <a href="/privacidade" className="underline">
              Política de Privacidade
            </a>
            . O uso de dados recebidos das APIs do Google segue a{" "}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" {...ext}>
              Política de Dados do Usuário dos Serviços de API do Google
            </a>
            , incluindo os requisitos de Uso Limitado.
          </p>
        </Section>

        <Section n={7} title="Dados e privacidade">
          <p>
            Para os dados dos pacientes, a clínica é a controladora e a TIVDC é a operadora, tratando os dados somente para
            prestar o serviço e conforme as instruções da clínica. Os detalhes estão na{" "}
            <a href="/privacidade" className="underline">
              Política de Privacidade
            </a>
            . Os dados pertencem à clínica: ao fim do contrato, ela pode pedir a exportação, e depois os dados são
            apagados, salvo o que a lei obrigar a guardar.
          </p>
        </Section>

        <Section n={8} title="Pacientes">
          <p>
            Pacientes recebem mensagens e podem usar páginas do sistema (confirmação, chegada, acompanhamento de
            atendimento) em nome da clínica. Pedidos sobre consulta, cancelamento, reagendamento ou dados pessoais devem ir
            primeiro à clínica; a TIVDC encaminha à clínica responsável o que receber. Mensagens de marketing só são
            enviadas a quem consentiu, e basta responder &quot;sair&quot; ou usar o link de descadastro para parar.
          </p>
        </Section>

        <Section n={9} title="Disponibilidade e suporte">
          <p>
            Trabalhamos para manter o sistema disponível o tempo todo, com monitoramento, alertas e cópias de segurança,
            mas podem ocorrer interrupções para manutenção ou por falha de fornecedores. Manutenções planejadas são feitas,
            sempre que possível, fora do horário de atendimento. O suporte é pelo e-mail{" "}
            <a href="mailto:suporte@tivdc.com.br" className="underline">
              suporte@tivdc.com.br
            </a>{" "}
            e pelo WhatsApp informado na contratação.
          </p>
        </Section>

        <Section n={10} title="Propriedade intelectual">
          <p>
            O software, a marca Conecta Saúde e os materiais do sistema pertencem à TIVDC. A clínica recebe o direito de
            uso enquanto o contrato estiver ativo, sem poder copiar, revender ou fazer engenharia reversa do sistema. O
            conteúdo cadastrado pela clínica (textos, modelos de mensagem, logotipo) continua sendo dela.
          </p>
        </Section>

        <Section n={11} title="Limitação de responsabilidade">
          <p>
            A TIVDC responde pelos danos que causar por culpa sua, na forma da lei. Não responde por decisões clínicas, por
            conteúdo enviado pela clínica, por resultados de campanhas de anúncio, nem por falhas de serviços de terceiros
            fora do seu controle. Salvo o que a lei não permitir limitar, a responsabilidade da TIVDC fica limitada ao valor
            pago pela clínica nos 12 meses anteriores ao fato.
          </p>
        </Section>

        <Section n={12} title="Cancelamento">
          <p>
            A clínica pode cancelar a qualquer momento, conforme o aviso prévio do contrato. A TIVDC pode suspender ou
            encerrar o acesso em caso de inadimplência ou de uso que viole estes termos, a lei ou as políticas das
            plataformas conectadas, avisando antes sempre que possível.
          </p>
        </Section>

        <Section n={13} title="Alterações e foro">
          <p>
            Estes termos podem ser atualizados; a data no topo indica a versão vigente, e mudanças relevantes são avisadas
            às clínicas. Vale a legislação brasileira, e fica eleito o foro da comarca de Vitória da Conquista (BA), salvo
            regra legal em contrário.
          </p>
        </Section>
      </div>
    </main>
  );
}
