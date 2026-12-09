"""Gera os arquivos finais da marca Conecta Saúde em brand/logo/svg.

Uso: python brand/fonte/gerar_marca.py
Depende de gerar_pulso.py (geometria do símbolo) e gerar_conceitos.py (nome em contornos, Geist 600).
"""
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent))
import gerar_pulso as gp  # noqa: E402
from gerar_conceitos import wordmark, f  # noqa: E402

BRAND = Path(__file__).resolve().parents[1]
SVG = BRAND / "logo" / "svg"
SVG.mkdir(parents=True, exist_ok=True)

# ---- paleta (ver brand/GUIA-DE-MARCA.md) ----
FLORESTA = "#0B2417"
VERDE = "#04865E"
VERDE_CLARO = "#3DDC97"
CORAL = "#E5553A"
BRANCO = "#FFFFFF"
PRETO = "#000000"

# esquemas: (anéis, nós, nome)
ESQUEMAS = {
    "cor": (VERDE, CORAL, FLORESTA),          # fundo claro
    "escuro": (VERDE_CLARO, CORAL, BRANCO),   # fundo Floresta ou escuro
    "verde": (VERDE, VERDE, VERDE),           # uma cor, verde
    "preto": (PRETO, PRETO, PRETO),
    "branco": (BRANCO, BRANCO, BRANCO),
}
TITULO = "Conecta Saúde"


def salvar(nome, w, h, corpo):
    (SVG / nome).write_text(gp.doc(w, h, corpo, TITULO), encoding="utf-8")


def gerar(prefixo="conecta-saude"):
    W, H = gp.W, gp.H
    # nome, horizontal (altura de maiúscula ≈ 0,42 da altura do símbolo)
    th = 132
    wm_h, fim_h = wordmark("Conecta Saúde", th, W + 28, H / 2 + 0.71 * th / 2)
    larg_h = round(fim_h + 20)
    # nome, empilhado
    te = 68
    _, larg_wm = wordmark("Conecta Saúde", te, 0, 0)
    lw = round(max(W, larg_wm) + 40)
    base = H + 40 + 0.71 * te
    wm_e, _ = wordmark("Conecta Saúde", te, (lw - larg_wm) / 2, base)
    he = round(base + 28)
    # só o nome
    wm_n, fim_n = wordmark("Conecta Saúde", th, 20, 20 + 0.71 * th)
    for esq, (aneis, nos, texto) in ESQUEMAS.items():
        simb = gp.simbolo_paths(aneis, nos)
        salvar(f"{prefixo}-simbolo-{esq}.svg", W, H, f'<g id="simbolo">{simb}</g>')
        salvar(f"{prefixo}-horizontal-{esq}.svg", larg_h, H,
               f'<g id="simbolo">{simb}</g><g id="nome"><path fill="{texto}" d="{wm_h}"/></g>')
        salvar(f"{prefixo}-empilhado-{esq}.svg", lw, he,
               f'<g id="simbolo" transform="translate({f((lw - W) / 2)} 0)">{simb}</g>'
               f'<g id="nome"><path fill="{texto}" d="{wm_e}"/></g>')
        salvar(f"{prefixo}-nome-{esq}.svg", round(fim_n + 20), round(40 + 0.71 * th),
               f'<g id="nome"><path fill="{texto}" d="{wm_n}"/></g>')


def gerar_pequeno():
    """Corte para tamanho pequeno (16–48 px): traço mais grosso, nós maiores, quadrado justo."""
    gp.T, gp.DOT, gp.FOLGA = 34.0, 25.0, 12.0
    W, H = gp.W, gp.H
    lado = W
    tx, ty = (lado - W) / 2, (lado - H) / 2
    for esq in ("cor", "escuro", "preto", "branco"):
        aneis, nos, _ = ESQUEMAS[esq]
        salvar(f"conecta-saude-icone-pequeno-{esq}.svg", lado, lado,
               f'<g id="simbolo" transform="translate({f(tx)} {f(ty)})">{gp.simbolo_paths(aneis, nos)}</g>')
    # avatar do WhatsApp / redes: fundo Floresta, símbolo dentro do círculo seguro (corte redondo)
    av = 640
    esc = av * 0.62 / W
    salvar("conecta-saude-avatar.svg", av, av,
           f'<rect width="{av}" height="{av}" fill="{FLORESTA}"/>'
           f'<g id="simbolo" transform="translate({f((av - W * esc) / 2)} {f((av - H * esc) / 2)}) '
           f'scale({f(esc)})">{gp.simbolo_paths(VERDE_CLARO, CORAL)}</g>')
    gp.T, gp.DOT, gp.FOLGA = 24.0, 18.0, 9.0


if __name__ == "__main__":
    gerar()
    gerar_pequeno()
    print("ok:", len(list(SVG.glob("*.svg"))), "arquivos em", SVG)
