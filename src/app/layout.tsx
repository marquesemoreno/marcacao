import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import "./globals.css";
import { cn } from "@/lib/utils";
import { SITE_URL } from "@/lib/site-url";
import { JanelaPergunta } from "@/components/ui/janela-pergunta";
import { Toaster } from "@/components/ui/sonner";
import { SessionProvider } from "@/components/session-provider";
import { TooltipProvider } from "@/components/ui/tooltip";

import { ThemeProvider } from "@/components/theme-provider";

const geistSans = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Conecta Saúde | CRM de atendimento, IA e gestão para clínicas",
  description:
    "WhatsApp oficial, Instagram, IA, confirmação de consultas, senhas e painel na TV em uma só plataforma para clínicas e consultórios.",
  openGraph: {
    title: "Conecta Saúde | CRM de atendimento, IA e gestão para clínicas",
    description:
      "WhatsApp oficial, Instagram, IA, confirmação de consultas, senhas e painel na TV em uma só plataforma para clínicas e consultórios.",
    url: SITE_URL,
    siteName: "Conecta Saúde",
    locale: "pt_BR",
    type: "website",
    images: [{ url: "/site/img/og.jpg", width: 1200, height: 630, alt: "Chat do Conecta Saúde com conversas de WhatsApp e Instagram" }],
  },
  twitter: {
    card: "summary_large_image",
    images: ["/site/img/og.jpg"],
    title: "Conecta Saúde | CRM de atendimento, IA e gestão para clínicas",
    description:
      "WhatsApp oficial, Instagram, IA, confirmação de consultas, senhas e painel na TV em uma só plataforma para clínicas e consultórios.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className="scroll-smooth" suppressHydrationWarning>
      <body
        className={cn(
          geistSans.variable,
          geistMono.variable,
          "font-sans antialiased bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
        )}
      >
        <SessionProvider>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
            <TooltipProvider>{children}</TooltipProvider>
          </ThemeProvider>
        </SessionProvider>
        <JanelaPergunta />
        <Toaster />
      </body>
    </html>
  );
}
