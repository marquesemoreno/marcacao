import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";
import { AFFILIATE_REF_COOKIE, AFFILIATE_REF_COOKIE_MAX_AGE } from "@/lib/affiliate";

export default withAuth(
  function middleware(req) {
    const { pathname, searchParams } = req.nextUrl;
    const role = req.nextauth.token?.role;

    const isAdminRoute = pathname.startsWith("/admin");
    const isClinicRoute = (pathname === "/clinic" || pathname.startsWith("/clinic/")) && !pathname.startsWith("/clinicas");
    const isBpoRoute = pathname === "/bpo" || pathname.startsWith("/bpo/");

    // Escritório de BPO financeiro: só a carteira (/bpo).
    if (role === "BPO" && (isAdminRoute || isClinicRoute)) {
      return NextResponse.redirect(new URL("/bpo", req.url));
    }
    if (isBpoRoute && role !== "BPO" && role !== "ADMIN") {
      return NextResponse.redirect(new URL(role === "CLINIC" ? "/clinic/inbox" : "/entrar", req.url));
    }

    if (isAdminRoute && role !== "ADMIN") {
      return NextResponse.redirect(new URL("/clinic/inbox", req.url));
    }
    // As páginas de /clinic/* exigem sessão CLINIC (requireClinicSession) e
    // quebram sem tratamento se um admin tentar acessá-las direto — manda o
    // admin pro equivalente dele em vez de deixar renderizar e estourar erro.
    if (isClinicRoute && role === "ADMIN") {
      return NextResponse.redirect(new URL("/admin/inbox", req.url));
    }
    if (isClinicRoute && role !== "CLINIC") {
      return NextResponse.redirect(new URL("/entrar", req.url));
    }
    // Login de médico só tem a tela "Meus pacientes" (o servidor também recusa o resto).
    const isDoctor = role === "CLINIC" && req.nextauth.token?.isDoctor === true;
    if (isClinicRoute && isDoctor && !pathname.startsWith("/clinic/medico")) {
      return NextResponse.redirect(new URL("/clinic/medico", req.url));
    }

    // Usuário da clínica já logado batendo na home ou na tela de login: manda
    // direto pro inbox (é a rotina de trabalho dele, não faz sentido ver a
    // landing page do marketplace nem o formulário de login de novo).
    const isEntryRoute = pathname === "/" || pathname === "/entrar";
    if (isEntryRoute && role === "BPO") {
      return NextResponse.redirect(new URL("/bpo", req.url));
    }
    if (isEntryRoute && role === "CLINIC") {
      return NextResponse.redirect(new URL(isDoctor ? "/clinic/medico" : "/clinic/inbox", req.url));
    }

    const requestHeaders = new Headers(req.headers);
    requestHeaders.set("x-pathname", pathname);
    const response = NextResponse.next({ request: { headers: requestHeaders } });

    // Tracking de afiliados: ?ref=CODIGO em qualquer página pública vira
    // cookie de 30 dias, lido depois em createAppointment (ver docs/obsidian/13).
    const ref = searchParams.get("ref");
    if (ref) {
      response.cookies.set(AFFILIATE_REF_COOKIE, ref, {
        maxAge: AFFILIATE_REF_COOKIE_MAX_AGE,
        path: "/",
        sameSite: "lax",
        // Só o servidor lê (createAppointment) — auditoria B14.
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
      });
    }

    return response;
  },
  {
    callbacks: {
      // Só exige sessão para as rotas protegidas — nas demais (incluindo
      // páginas públicas como /clinicas, /procedimentos, /buscar com ?ref=), deixa passar.
      authorized: ({ token, req }) => {
        const { pathname } = req.nextUrl;
        const isAdminRoute = pathname.startsWith("/admin");
        const isClinicRoute = (pathname === "/clinic" || pathname.startsWith("/clinic/")) && !pathname.startsWith("/clinicas");
        const isBpoRoute = pathname === "/bpo" || pathname.startsWith("/bpo/");

        if (isAdminRoute || isClinicRoute || isBpoRoute) {
          return !!token;
        }
        return true;
      },
    },
    pages: { signIn: "/entrar" },
  }
);

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
