# Configuração do Supabase

Para criar um login, conceder acesso de administrador ou vincular o usuário a uma equipe, consulte [Logins e grupos](LOGINS_E_GRUPOS.md).

## Correção de erro `column "empresa_id" does not exist`

Se os scripts 007–010 já foram aplicados, mas gravar uma jornada apresenta esse erro, execute **somente `sql/011_compatibilidade_banco_legado.sql`**, inteiro, no SQL Editor. Ele corrige funções para funcionar com ou sem a estrutura opcional de empresa/horários. Não adiciona colunas, não troca de banco e não regrava funcionários ou jornadas. Depois, atualize o site e repita a operação. Não é necessário reaplicar os scripts de criação de tabelas para resolver esse erro.

O teste `tests/legacy_schema_compat.sql` é exclusivo para banco descartável e não deve ser executado em produção.

1. Crie uma conta em [Supabase](https://supabase.com/dashboard) e escolha **New project**. Escolha organização, nome, região e senha forte do banco. Guarde essa senha fora do repositório.
2. Após a criação, abra **Project Settings → API Keys**. Copie a **Project URL** e a **publishable key** (`sb_publishable_...`). Em instalações com painel antigo, a chave `anon` pública pode existir, mas prefira a publicável. Jamais copie `secret`, `service_role`, senha do banco ou token de usuário para o código.
3. Edite somente `js/config.js`: defina `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` como strings. Esses valores são públicos; a segurança dos dados depende das políticas do banco.
4. Em **SQL Editor → New query**, execute as migrações numeradas de 001 a 016 em ordem num projeto vazio. Em uma instalação existente, execute apenas as pendentes. A 012 retira a trava de cinco dias por semana e a 013 aplica as metas de DSR por período. Reexecutar a 007 ou a 009 após essas atualizações reinstala a trava antiga.
5. Em **Database → Table Editor**, confira `empresas`, `funcionarios`, `jornadas`, `perfis`, `perfil_equipes`, `auditoria` e `migracoes_locais`. Confira as políticas RLS em cada tabela. No SQL Editor, execute `select tablename,rowsecurity from pg_tables where schemaname='public';`; todas essas tabelas devem apresentar `true`.
6. Em **Authentication → Providers → Email**, habilite login por e-mail/senha e desative **Allow new users to sign up** em **Authentication → Settings/General** (o nome pode variar no painel). O frontend não oferece cadastro público, mas desativá-lo no Auth é obrigatório.
7. Em **Authentication → URL Configuration**, configure **Site URL** com a URL HTTPS exata do GitHub Pages, inclusive `/nome-do-repositorio/`. Adicione nas **Redirect URLs** a URL `https://usuario.github.io/repositorio/index.html`. Para testes locais, adicione `http://localhost:8000/index.html`. Não use curingas amplos em produção.
8. Siga o [guia de logins e grupos](LOGINS_E_GRUPOS.md) para criar as contas e vincular cada uma ao setor correto.
9. Confira o acesso com duas contas de setores distintos.
10. Para recuperação de senha, configure o template de e-mail e remetente em **Authentication → Email Templates**. O método `resetPasswordForEmail` envia o usuário de volta a `index.html`; a página exibe o formulário para nova senha. Para uso empresarial e volume maior, configure SMTP próprio conforme a [documentação de e-mail do Supabase](https://supabase.com/docs/guides/auth/auth-smtp). Sem entrega de e-mail configurada, convites e recuperação podem não chegar.
11. Sirva o site localmente (`python -m http.server 8000`) e entre com o administrador. Crie um funcionário, registre e corrija uma jornada, recarregue a página. No Table Editor, confira as tabelas `funcionarios`, `jornadas` e `auditoria`.
12. Teste com usuário `funcionario`, `visualizacao` legado, gestor da Equipe A, gestor de outra equipe e usuário sem perfil. Verifique via interface **e via chamadas diretas à Data API**: anônimo não lê, funcionário não grava, gestor não lê equipe alheia, perfil inativo não recebe dados, e inserção direta em `jornadas` ou alteração de `perfis` falha. Verifique também as regras de sete dias e domingos usando a RPC. Esses testes dependem do projeto Supabase real e não foram executados neste ambiente.

## Atenção à configuração de API

Em **Settings → Data API**, mantenha `public` exposto para as consultas e RPCs usadas pelo frontend. Os grants e RLS dos scripts restringem o acesso. Não conceda `INSERT`, `UPDATE` ou `DELETE` das tabelas a `authenticated` ou `anon`. A chave publicável autoriza acesso ao projeto, mas não substitui o token de login nem contorna RLS.

Referências: [instalação do SDK](https://supabase.com/docs/reference/javascript/installing), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [funções SQL](https://supabase.com/docs/guides/database/functions), [redirecionamentos](https://supabase.com/docs/guides/auth/redirect-urls), [configuração do Auth](https://supabase.com/docs/guides/auth/general-configuration).
