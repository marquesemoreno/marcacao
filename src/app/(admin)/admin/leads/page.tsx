import { Mail, FileText } from "lucide-react";
import { WhatsAppIcon } from "@/components/icons/whatsapp-icon";
import { PageHeader } from "@/components/clinic/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listPartnerLeads } from "@/actions/partner-leads";
import { PartnerLeadStatusForm } from "@/components/admin/partner-lead-status-form";
import { ApproveClinicDialog } from "@/components/admin/approve-clinic-dialog";
import { AiOutreachControl } from "@/components/admin/ai-outreach-control";
import { AddLeadDialog } from "@/components/admin/add-lead-dialog";
import { ImportLeadsCsvDialog } from "@/components/admin/import-leads-csv-dialog";
import { SendOutreachButton } from "@/components/admin/send-outreach-button";
import {
  partnerLeadStatusLabels,
  partnerLeadStatusVariant,
  formatPhone,
  buildWhatsAppLink,
  getBaseUrl,
} from "@/lib/format";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AdminLeadsPage() {
  const leads = await listPartnerLeads();
  const partnerUrl = `${getBaseUrl()}/demonstracao`;

  return (
    <div className="soft-canvas h-full overflow-y-auto text-slate-900 dark:text-slate-100">
      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 md:p-8">
      <PageHeader
        title="Leads de clínicas"
        subtitle={<>Contatos do formulário público em <code>/demonstracao</code>.</>}
        search={false}
        actions={
          <>
            <AddLeadDialog />
            <ImportLeadsCsvDialog />
            <Button
              render={<a href="/demonstracao" target="_blank" rel="noopener noreferrer" />}
              nativeButton={false}
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 rounded-full px-4"
            >
              <FileText className="h-4 w-4" />
              Página de credenciamento
            </Button>
          </>
        }
      />

      <AiOutreachControl />

      {leads.length === 0 ? (
        <p className="glass-surface p-8 text-center text-sm text-slate-600 dark:text-slate-400">Nenhum lead recebido ainda.</p>
      ) : (
        <div className="space-y-3">
          {leads.map((lead) => {
            const greeting = lead.contactName ? `Olá, ${lead.contactName}!` : "Olá!";
            return (
            <Card key={lead.id}>
              <CardHeader className="pb-2">
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {lead.clinicName}
                  <Badge variant={partnerLeadStatusVariant[lead.status]}>
                    {partnerLeadStatusLabels[lead.status]}
                  </Badge>
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  {lead.contactName ? `${lead.contactName} · ` : ""}
                  {lead.neighborhood}
                </p>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
                  <p>
                    <span className="text-muted-foreground">Telefone: </span>
                    {formatPhone(lead.phone)}
                  </p>
                  <p>
                    <span className="text-muted-foreground">E-mail: </span>
                    {lead.email ?? "—"}
                  </p>
                  <p className="sm:col-span-2">
                    <span className="text-muted-foreground">Especialidades/exames: </span>
                    {lead.specialties}
                  </p>
                  {lead.notes && (
                    <p className="sm:col-span-2">
                      <span className="text-muted-foreground">Observações: </span>
                      {lead.notes}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex flex-wrap gap-2">
                    <Button
                      render={
                        <a
                          href={buildWhatsAppLink(
                            lead.phone,
                            `${greeting} Vi seu cadastro de interesse em ser parceiro da Conecta Saúde. Podemos conversar?`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                      nativeButton={false}
                      size="sm"
                      className="h-9 gap-1.5 rounded-full bg-emerald-600 px-4 text-white hover:bg-emerald-700"
                    >
                      <WhatsAppIcon className="h-4 w-4" />
                      Chamar no WhatsApp
                    </Button>
                    {lead.email && (
                      <Button
                        render={<a href={`mailto:${lead.email}`} />}
                        nativeButton={false}
                        variant="outline"
                        size="sm"
                        className="h-9 gap-1.5 rounded-full px-4"
                      >
                        <Mail className="h-4 w-4" />
                        E-mail
                      </Button>
                    )}
                    <Button
                      render={
                        <a
                          href={buildWhatsAppLink(
                            lead.phone,
                            `${greeting} Segue o link de credenciamento da Conecta Saúde para a ${lead.clinicName}: ${partnerUrl}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                      nativeButton={false}
                      variant="outline"
                      size="sm"
                      className="h-9 gap-1.5 rounded-full px-4"
                    >
                      <FileText className="h-4 w-4" />
                      Enviar proposta
                    </Button>
                    <SendOutreachButton leadId={lead.id} />
                    {lead.status !== "PARTNER" && (
                      <ApproveClinicDialog
                        leadId={lead.id}
                        clinicName={lead.clinicName}
                        phone={lead.phone}
                        neighborhood={lead.neighborhood}
                      />
                    )}
                  </div>
                  <PartnerLeadStatusForm leadId={lead.id} status={lead.status} />
                </div>
              </CardContent>
            </Card>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}
