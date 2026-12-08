# Segurança

Este repositório é público. O site roda no GitHub Pages e os dados ficam no Supabase.

## O que pode ficar público

- `js/config.js` tem só o endereço do projeto Supabase e a **chave publicável** (`sb_publishable_...`). Ela é feita para
  ficar no navegador: qualquer pessoa que abre o site já a vê. Quem protege os dados é o banco.
- Os scripts de `sql/admin/` são **modelos**, com exemplos fictícios (`pessoa@empresa.com.br`, `NOME DO GESTOR`).

## O que nunca pode ser publicado

- A chave `service_role` / `sb_secret_...` do Supabase, senhas e tokens.
- Dados reais de funcionários: nomes, e-mails, matrículas, CPF, planilhas exportadas ou importadas.
- Scripts de `sql/admin/` preenchidos. Copie o modelo para **`sql/admin/privado/`** (ignorada pelo git) antes de preencher.

## Proteções

- **Banco:** RLS ligado em todas as tabelas. As alterações passam por funções `security definer` com
  `search_path` vazio, que conferem o perfil (geral, administrador, gestor, gerente, funcionário) e o setor/gestor.
  Gatilhos no banco repetem as regras da escala (7 dias seguidos, domingos, DSR, férias), mesmo se o site for burlado.
- **Login:** não há cadastro público. No Supabase, *Authentication → Sign In / Providers*: **Allow new users to sign up**
  desligado. Conta sem perfil em `public.perfis` não vê nada.
- **Site:** Content-Security-Policy em `index.html` (só scripts do próprio site e das bibliotecas conferidas por SRI,
  conexão só com o Supabase do projeto, sem estilos ou scripts inline). As bibliotecas externas (supabase-js, ExcelJS,
  SheetJS) são carregadas com versão fixa e hash de integridade (SRI). O site não abre dentro de outra página
  (proteção contra clickjacking em `js/app.js`). Textos vindos do banco são escapados antes de ir para a tela, e as
  planilhas exportadas neutralizam fórmulas (`=`, `+`, `-`, `@`).

## Ao mudar algo

- Trocou o projeto Supabase em `js/config.js`? Troque também o endereço em `connect-src` na CSP do `index.html`.
- Trocou a versão de uma biblioteca? Atualize a URL e o hash `integrity` juntos
  (`curl -sL URL | openssl dgst -sha384 -binary | openssl base64 -A`).

## Como avisar um problema

Encontrou uma falha de segurança? Não abra uma issue pública: fale diretamente com os mantenedores do repositório.
