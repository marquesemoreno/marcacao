"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";

/** Visual verde-floresta (08/12/2026): o painel (/clinic, /admin) abre no tema claro. Até aqui
 * o padrão era escuro e o next-themes gravava "dark" para todo mundo, sem distinguir de quem
 * escolheu. Por isso volta uma vez para o claro (marca MIGRATION_KEY); depois disso a escolha no
 * menu do usuário sempre vence. O site dos pacientes não muda (ThemeProvider "system"). */
const MIGRATION_KEY = "panel-theme-default";

export function PanelThemeDefault() {
  const { setTheme } = useTheme();
  useEffect(() => {
    if (localStorage.getItem(MIGRATION_KEY) === "light") return;
    localStorage.setItem(MIGRATION_KEY, "light");
    setTheme("light");
  }, [setTheme]);
  return null;
}
