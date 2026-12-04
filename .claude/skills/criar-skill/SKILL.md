---
name: criar-skill
description: Uso interno da TIVDC. Cria, revisa ou enxuga uma skill (SKILL.md) deste projeto em .claude/skills/ — frontmatter que dispara na hora certa, instruções curtas e verificáveis, referências separadas quando passam de ~150 linhas. Use quando pedirem "criar uma skill", "transformar esse processo em skill", "a skill não está sendo usada" ou "revisar a skill X".
---

# Criar ou revisar uma skill do Conecta (uso interno)

Inspirado no método de criação de skills do MazyOS, resumido e reescrito para este repositório.

## 1. Gatilho (o mais importante)
O modelo só lê o corpo se a `description` combinar com o pedido. Ela deve dizer:
- **o que faz**, em uma frase com os substantivos do domínio;
- **quando usar**, com as palavras que o usuário realmente fala ("régua", "disparo", "DRE");
- **quando não usar**, se houver outra skill ou tela parecida.

## 2. Corpo
- Comece pelo contexto que o modelo não tem: onde ficam os arquivos, quais regras do
  negócio valem (LGPD, CFM, isolamento por clínica, migrations no Supabase).
- Escreva passos que dá para conferir ("rodar `npx vitest run src/lib/x.test.ts`"), não
  conselhos genéricos ("garanta qualidade").
- Diga o porquê de cada regra que parece arbitrária — o modelo generaliza melhor.
- Até ~150 linhas no SKILL.md; detalhes longos em `references/*.md`, citados pelo caminho.

## 3. Segurança
- Este repositório é **público**: nada de segredo, telefone de paciente, dado de cliente ou
  conteúdo pago de terceiros dentro da skill.
- Conteúdo adaptado de outro repositório: confira a licença; sem licença, reescreva com
  texto próprio e cite só a inspiração.

## 4. Verificação
1. Abra uma sessão nova e faça um pedido que deveria acionar a skill: ela foi usada?
2. Faça um pedido parecido que **não** deveria acionar: ela ficou de fora?
3. Siga os passos como se não conhecesse o projeto: algum depende de algo não escrito?
4. Registre a skill nova no índice de memória do projeto se ela mudar o jeito de trabalhar.
