# Gravador dos vídeos de apresentação

Grava os vídeos do `docs/roteiro-videos.md` na **clínica demo**, com cursor visível e a narração da Thalita.
Ele fica fora do app (tem `node_modules` próprio e não entra no `tsc` do projeto).

```powershell
cd tools\gravador
npm install                  # só da primeira vez
npm run login                # abre o painel: VOCÊ entra com ana@clinicavida.demo (a sessão dura 12 h)
npm run login -- gestao      # demo@clinicavida.demo (Relatório, IA, WhatsApp)
npm run login -- medico      # livia@clinicavida.demo (vídeo 3)
npm run gravar -- 2          # grava o vídeo 2 inteiro → narracao\videos\video-2.mp4
npm run gravar -- 2 v2-c4    # regrava só a cena v2-c4 e remonta o vídeo
```

- Antes, rode o seed da demo (`scripts/seed-demo-clinic.ts`) no mesmo dia, e gere as falas
  (`python narracao/gerar.py Thalita 1 2`).
- As cenas ficam em `cenas/video-N.ts`. Cada cena tem a mesma id da fala (`v2-c1` …) e dura o tempo da fala.
- As cenas do vídeo 1 enviam mensagens e finalizam conversas na demo (nada sai de verdade). Para regravar,
  rode o seed de novo.
- O seed salva os links da TV, do totem, do QR e da ficha em `narracao/.auth/demo-links.json` (vídeo 3).
- As sessões (`narracao/.auth/`) e os vídeos ficam em `narracao/`, que está fora do git.
- Vídeo 3: grave num dia útil logo depois do seed (a agenda de hoje é montada em volta da hora do seed).
