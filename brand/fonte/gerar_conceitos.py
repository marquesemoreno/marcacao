"""Gera os SVGs dos conceitos de logo do Conecta Saúde (etapa preto e branco).

Uso: python brand/fonte/gerar_conceitos.py
Saída: brand/conceitos/*.svg
Wordmark: Geist (OFL) peso 600, convertida em contornos — nenhum texto vivo no SVG.
"""
from math import cos, sin, radians
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

RAIZ = Path(__file__).resolve().parents[2]
SAIDA = RAIZ / "brand" / "conceitos"
SAIDA.mkdir(parents=True, exist_ok=True)
FONTE = RAIZ / "node_modules/next/dist/esm/next-devtools/server/font/geist-latin.woff2"

PRETO = "#000"


def f(n):
    return f"{n:.2f}".rstrip("0").rstrip(".")


def pt(cx, cy, r, ang):
    """Ponto no círculo; ângulo em graus, 0 = direita, positivo = sentido anti-horário na tela."""
    return cx + r * cos(radians(ang)), cy - r * sin(radians(ang))


def arco_c(cx, cy, r_med, esp, abertura, abre_para=0):
    """Anel em C com pontas arredondadas.
    r_med: raio da linha média; esp: espessura; abertura: graus totais do vão; abre_para: direção do vão."""
    ro, ri, rc = r_med + esp / 2, r_med - esp / 2, esp / 2
    a1 = abre_para + abertura / 2       # ponta de cima (sentido anti-horário a partir do vão)
    a2 = abre_para - abertura / 2 + 360  # ponta de baixo
    large = 1 if (a2 - a1) > 180 else 0
    o1, o2 = pt(cx, cy, ro, a1), pt(cx, cy, ro, a2)
    i1, i2 = pt(cx, cy, ri, a1), pt(cx, cy, ri, a2)
    return (
        f"M{f(o1[0])} {f(o1[1])}"
        f"A{f(ro)} {f(ro)} 0 {large} 0 {f(o2[0])} {f(o2[1])}"
        f"A{f(rc)} {f(rc)} 0 0 0 {f(i2[0])} {f(i2[1])}"
        f"A{f(ri)} {f(ri)} 0 {large} 1 {f(i1[0])} {f(i1[1])}"
        f"A{f(rc)} {f(rc)} 0 0 0 {f(o1[0])} {f(o1[1])}Z"
    )


def circulo(cx, cy, r):
    return (f"M{f(cx - r)} {f(cy)}A{f(r)} {f(r)} 0 1 0 {f(cx + r)} {f(cy)}"
            f"A{f(r)} {f(r)} 0 1 0 {f(cx - r)} {f(cy)}Z")


def meio_disco(cx, cy, r, para_cima=True):
    """Meio disco; para_cima=True é uma cúpula (lado reto embaixo)."""
    sweep = 1 if para_cima else 0
    return f"M{f(cx - r)} {f(cy)}A{f(r)} {f(r)} 0 0 {sweep} {f(cx + r)} {f(cy)}Z"


def svg(d, titulo, largura=256, altura=256, extra=""):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {largura} {altura}" '
            f'width="{largura}" height="{altura}" role="img" aria-labelledby="t">'
            f'<title id="t">{titulo}</title>'
            '<g id="simbolo">' + "".join(f'<path fill="{PRETO}" d="{x}"/>' for x in d.split("|"))
            + f'</g>{extra}</svg>\n')


# ---------- wordmark em contornos ----------
_fonte = None


def wordmark(texto, tamanho, x0, baseline, rastreio=-0.01):
    global _fonte
    if _fonte is None:
        _fonte = instantiateVariableFont(TTFont(FONTE), {"wght": 600})
    gs, cmap = _fonte.getGlyphSet(), _fonte.getBestCmap()
    upm = _fonte["head"].unitsPerEm
    esc = tamanho / upm
    pen = SVGPathPen(gs, ntos=f)
    x = x0
    for ch in texto:
        nome = cmap[ord(ch)]
        tp = TransformPen(pen, (esc, 0, 0, -esc, x, baseline))
        gs[nome].draw(tp)
        x += (gs[nome].width + rastreio * upm) * esc
    return pen.getCommands(), x


# ---------- conceitos ----------
CONCEITOS = {}

# A — Acolhe: um C largo de pontas redondas acolhe um ponto que chega pela abertura.
CONCEITOS["a"] = (
    "Acolhe",
    arco_c(138, 128, 82, 44, 84) + circulo(176, 128, 24),
)

def _inter(c1, r1, c2, r2, cima=True):
    """Interseção de dois círculos; devolve o ponto de cima (y menor) ou o de baixo."""
    from math import sqrt
    dx, dy = c2[0] - c1[0], c2[1] - c1[1]
    d = sqrt(dx * dx + dy * dy)
    a = (r1 * r1 - r2 * r2 + d * d) / (2 * d)
    h = sqrt(r1 * r1 - a * a)
    mx, my = c1[0] + a * dx / d, c1[1] + a * dy / d
    p = (mx + h * dy / d, my - h * dx / d)
    q = (mx - h * dy / d, my + h * dx / d)
    return (p if p[1] < q[1] else q) if cima else (p if p[1] > q[1] else q)


def _arco(c, r, p, q, horario, curto=None):
    """Comando A de p até q no círculo (c, r); horario = sentido horário na tela.
    curto=True escolhe o arco curto (ignora 'horario')."""
    from math import atan2, degrees
    a1 = degrees(atan2(p[1] - c[1], p[0] - c[0]))
    a2 = degrees(atan2(q[1] - c[1], q[0] - c[0]))
    vao_h = (a2 - a1) % 360          # ângulo percorrido no sentido horário (y para baixo)
    if curto is not None:
        horario = vao_h <= 180
    vao = vao_h if horario else 360 - vao_h
    return f"A{f(r)} {f(r)} 0 {1 if vao > 180 else 0} {1 if horario else 0} {f(q[0])} {f(q[1])}"


def anel_cortado(c, r_med, esp, c_sobre, folga, girar=False):
    """Anel (centro c) que passa POR BAIXO do anel de centro c_sobre (à esquerda) no cruzamento de cima.
    girar=True devolve a mesma peça girada 180° em torno de (128,128)."""
    ro, ri = r_med + esp / 2, r_med - esp / 2
    ce, cn = ro + folga, ri - folga          # bordas do corte, concêntricas ao anel de cima
    a = _inter(c, ro, c_sobre, ce)
    b = _inter(c, ro, c_sobre, cn)
    bi = _inter(c, ri, c_sobre, cn)
    ai = _inter(c, ri, c_sobre, ce)
    d = (f"M{f(a[0])} {f(a[1])}" + _arco(c, ro, a, b, True) + _arco(c_sobre, cn, b, bi, None, True)
         + _arco(c, ri, bi, ai, False) + _arco(c_sobre, ce, ai, a, None, True) + "Z")
    if girar:
        import re
        # gira só coordenadas de ponto: M x y e os dois últimos números de cada A
        partes = re.findall(r"([MAZ])([^MAZ]*)", d)
        res = ""
        for cmd, args in partes:
            n = [float(x) for x in re.findall(r"-?[0-9.]+", args)]
            if cmd == "M":
                res += f"M{f(256 - n[0])} {f(256 - n[1])}"
            elif cmd == "A":
                res += f"A{f(n[0])} {f(n[1])} 0 {int(n[3])} {int(n[4])} {f(256 - n[5])} {f(256 - n[6])}"
            else:
                res += "Z"
        d = res
    return d


# B — Elo: dois anéis iguais entrelaçados (um passa por cima, depois por baixo) — clínica e paciente ligados.
_E1, _E2, _RM, _ES, _FG = (98, 128), (158, 128), 62, 30, 9
CONCEITOS["b"] = (
    "Elo",
    anel_cortado(_E2, _RM, _ES, _E1, _FG, girar=True) + "|" + anel_cortado(_E2, _RM, _ES, _E1, _FG),
)

# C — Fluxo: dois Cs de mesma espessura, um dentro do outro, virados um para o outro — diálogo contínuo.
CONCEITOS["c"] = (
    "Fluxo",
    arco_c(141, 128, 90, 32, 90, 0) + arco_c(141, 128, 38, 32, 100, 180),
)

if __name__ == "__main__":
    for k, (nome, d) in CONCEITOS.items():
        (SAIDA / f"conceito-{k}-simbolo.svg").write_text(
            svg(d, f"Conecta Saúde — conceito {k.upper()} {nome}"), encoding="utf-8")

        # lockup horizontal: símbolo 256 + espaço + wordmark (altura de maiúscula ≈ 0,36 do símbolo)
        tam = 150
        wm, fim = wordmark("Conecta Saúde", tam, 256 + 24, 128 + 0.71 * tam / 2)
        larg = int(fim + 8)
        extra = f'<g id="wordmark"><path fill="{PRETO}" d="{wm}"/></g>'
        (SAIDA / f"conceito-{k}-horizontal.svg").write_text(
            svg(d, f"Conecta Saúde — conceito {k.upper()} {nome}", larg, 256, extra), encoding="utf-8")

    print("ok:", sorted(p.name for p in SAIDA.glob("*.svg")))
