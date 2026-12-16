import { Geist } from "next/font/google";
import { Navbar } from "@/components/public/navbar";
import { SiteFooter } from "@/components/public/landing/site-footer";
import { AIAssistantWidget } from "@/components/public/ai-assistant-widget";
import { isPublicChatEnabled } from "@/lib/public-features";

// Títulos do site em Geist (brand/GUIA-DE-MARCA.md §6), via a classe `font-display`.
const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap", weight: ["600"] });

export default function PublicLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className={`${geist.variable} flex min-h-screen flex-col`}>
      <Navbar />
      <div className="flex-1">{children}</div>
      <SiteFooter />
      {isPublicChatEnabled() && <AIAssistantWidget />}
    </div>
  );
}
