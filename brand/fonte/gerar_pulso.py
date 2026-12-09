"""Símbolo "Pulso & Elo" do Conecta Saúde, reconstruído em geometria exata.

Duas peças iguais (uma girada 180°). Cada peça = um anel aberto que, no fim, faz uma curva
e entra no centro do outro anel, terminando num ponto (nó). Só arcos de círculo: sem Bézier solto.

Uso: python brand/fonte/gerar_pulso.py
"""
from math import atan2, cos, sin, radians, degrees, hypot
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent))
from gerar_conceitos import wordmark, f  # noqa: E402  (reaproveita a conversão da Geist)

SAIDA = Path(__file__).resolve().parents[1] / "conceitos"

# ---- parâmetros (unidade = 1/320 da largura) ----
W, H = 320, 224
CA, CB = (110.0, 112.0), (210.0, 112.0)   # centros dos anéis
R = 80.0        # raio da linha média
T = 24.0        # espessura do traço
DOT = 18.0      # raio do nó
TH = 215.0      # ângulo (y para baixo) onde o braço encontra o anel
FOLGA = 9.0     # vão entre a ponta de um anel e o traço do outro


def ponto(c, r, a):
    return c[0] + r * cos(radians(a)), c[1] + r * sin(radians(a))


def ang(c, p):
    return degrees(atan2(p[1] - c[1], p[0] - c[0])) % 360


def peca():
    """Peça cujo anel é o B e cujo nó fica no centro de A. Devolve (path_traço, path_nó)."""
    J = ponto(CB, R, TH)
    t = (-sin(radians(TH)), cos(radians(TH)))          # tangente em J (sentido horário)
    n = (-t[1], t[0])
    v = (J[0] - CA[0], J[1] - CA[1])
    s = -(v[0] ** 2 + v[1] ** 2) / (2 * (n[0] * v[0] + n[1] * v[1]))
    O1 = (J[0] + s * n[0], J[1] + s * n[1])
    r1 = abs(s)
    aJ = ang(O1, J)
    d1 = 1 if (-sin(radians(aJ)) * t[0] + cos(radians(aJ)) * t[1]) > 0 else -1
    aC = ang(O1, CA)

    # ponta do anel B: recua até ficar a FOLGA do traço do anel A
    fim = TH + 1
    while True:
        e = ponto(CB, R, fim % 360)
        if fim - TH > 180 and hypot(e[0] - CA[0], e[1] - CA[1]) < R + T + FOLGA:
            fim -= 1
            break
        fim += 1
        if fim > TH + 359:
            raise RuntimeError("sem ponta")
    # ajuste fino em décimos de grau
    while hypot(*(a - b for a, b in zip(ponto(CB, R, fim % 360), CA))) < R + T + FOLGA:
        fim -= 0.1
    aE = fim % 360

    h = T / 2

    def lado(c, r, a, d, esq):
        # à esquerda de quem anda no sentido horário fica o lado de fora
        rr = r + h if (esq == (d == 1)) else r - h
        return ponto(c, rr, a), rr

    def arco(c, rr, a0, a1, d):
        span = (a1 - a0) % 360 if d == 1 else (a0 - a1) % 360
        q = ponto(c, rr, a1)
        return f"A{f(rr)} {f(rr)} 0 {1 if span > 180 else 0} {1 if d == 1 else 0} {f(q[0])} {f(q[1])}"

    # lado esquerdo: nó → J → ponta
    p0, rl1 = lado(O1, r1, aC, d1, True)
    _, rl2 = lado(CB, R, TH, 1, True)
    d = f"M{f(p0[0])} {f(p0[1])}" + arco(O1, rl1, aC, aJ, d1) + arco(CB, rl2, TH, aE, 1)
    # tampa redonda na ponta
    pr, rr2 = lado(CB, R, aE, 1, False)
    d += f"A{f(h)} {f(h)} 0 0 1 {f(pr[0])} {f(pr[1])}"
    # lado direito de volta: ponta → J → nó
    _, rr1 = lado(O1, r1, aJ, d1, False)
    d += arco(CB, rr2, aE, TH, -1) + arco(O1, rr1, aJ, aC, -d1) + "Z"
    no = (f"M{f(CA[0] - DOT)} {f(CA[1])}A{f(DOT)} {f(DOT)} 0 1 0 {f(CA[0] + DOT)} {f(CA[1])}"
          f"A{f(DOT)} {f(DOT)} 0 1 0 {f(CA[0] - DOT)} {f(CA[1])}Z")
    return d, no


def girar(d):
    import re
    res = ""
    for cmd, args in re.findall(r"([MAZ])([^MAZ]*)", d):
        n = [float(x) for x in re.findall(r"-?[0-9.]+", args)]
        if cmd == "M":
            res += f"M{f(W - n[0])} {f(H - n[1])}"
        elif cmd == "A":
            res += f"A{f(n[0])} {f(n[1])} 0 {int(n[3])} {int(n[4])} {f(W - n[5])} {f(H - n[6])}"
        else:
            res += "Z"
    return res


def simbolo_paths(cor="#000", cor_no=None):
    """cor = anéis e braços; cor_no = os dois nós (padrão: mesma cor)."""
    tr, no = peca()
    cn = cor_no or cor
    return (f'<path fill="{cor}" d="{tr}"/><path fill="{cor}" d="{girar(tr)}"/>'
            f'<path fill="{cn}" d="{no}"/><path fill="{cn}" d="{girar(no)}"/>')


def doc(w, h, corpo, titulo):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {f(w)} {f(h)}" width="{f(w)}" '
            f'height="{f(h)}" role="img" aria-labelledby="t"><title id="t">{titulo}</title>{corpo}</svg>\n')


if __name__ == "__main__":
    SAIDA.mkdir(parents=True, exist_ok=True)
    # símbolo num quadrado 256 (centralizado), para ícones e para a folha de conceitos
    esc = 236 / W
    sq = (f'<g id="simbolo" transform="translate({f((256 - W * esc) / 2)} {f((256 - H * esc) / 2)}) '
          f'scale({f(esc)})">{simbolo_paths()}</g>')
    (SAIDA / "pulso-simbolo.svg").write_text(doc(256, 256, sq, "Conecta Saúde — símbolo"), encoding="utf-8")

    # horizontal: símbolo com altura 224 + nome em uma linha
    tam = 132
    wm, fim = wordmark("Conecta Saúde", tam, W + 28, H / 2 + 0.71 * tam / 2)
    corpo = f'<g id="simbolo">{simbolo_paths()}</g><g id="wordmark"><path fill="#000" d="{wm}"/></g>'
    (SAIDA / "pulso-horizontal.svg").write_text(doc(fim + 16, H, corpo, "Conecta Saúde"), encoding="utf-8")

    # empilhado: símbolo em cima, nome embaixo, centralizados
    tam = 68
    wm, fim = wordmark("Conecta Saúde", tam, 0, 0)
    larg_wm = fim
    lw = max(W, larg_wm) + 32
    base = H + 40 + 0.71 * tam
    wm, _ = wordmark("Conecta Saúde", tam, (lw - larg_wm) / 2, base)
    corpo = (f'<g id="simbolo" transform="translate({f((lw - W) / 2)} 0)">{simbolo_paths()}</g>'
             f'<g id="wordmark"><path fill="#000" d="{wm}"/></g>')
    (SAIDA / "pulso-empilhado.svg").write_text(doc(lw, base + 28, corpo, "Conecta Saúde"), encoding="utf-8")
    print("ok")
