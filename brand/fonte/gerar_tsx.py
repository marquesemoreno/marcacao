"""Exporta a geometria do logo para src/components/brand/logo-paths.ts (usado por logo.tsx).

Uso: python brand/fonte/gerar_tsx.py
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent))
import gerar_pulso as gp  # noqa: E402
from gerar_conceitos import wordmark  # noqa: E402

RAIZ = Path(__file__).resolve().parents[2]
DEST = RAIZ / "src" / "components" / "brand" / "logo-paths.ts"


def pecas():
    tr, no = gp.peca()
    return [tr, gp.girar(tr)], [no, gp.girar(no)]


aneis, nos = pecas()
th = 132
nome, fim = wordmark("Conecta Saúde", th, gp.W + 28, gp.H / 2 + 0.71 * th / 2)
larg = round(fim + 20)

gp.T, gp.DOT, gp.FOLGA = 34.0, 25.0, 12.0  # corte para tamanho pequeno
aneis_p, nos_p = pecas()

js = lambda xs: "[\n    " + ",\n    ".join(f'"{x}"' for x in xs) + ",\n  ]"  # noqa: E731
DEST.write_text(
    "// Gerado por brand/fonte/gerar_tsx.py — não edite à mão.\n"
    "// Geometria do logo Conecta Saúde (ver brand/GUIA-DE-MARCA.md).\n\n"
    f"export const SIMBOLO_W = {gp.W};\nexport const SIMBOLO_H = {gp.H};\nexport const LOCKUP_W = {larg};\n\n"
    f"export const SIMBOLO = {{\n  aneis: {js(aneis)},\n  nos: {js(nos)},\n}} as const;\n\n"
    f"/** Corte para tamanho pequeno (abaixo de 48 px): traço mais grosso, nós maiores. */\n"
    f"export const SIMBOLO_PEQUENO = {{\n  aneis: {js(aneis_p)},\n  nos: {js(nos_p)},\n}} as const;\n\n"
    f"/** \"Conecta Saúde\" em Geist 600, em contornos, posicionado à direita do símbolo. */\n"
    f'export const NOME = "{nome}";\n',
    encoding="utf-8",
)
print("ok", DEST)
