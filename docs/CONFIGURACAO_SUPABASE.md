# Configuração do Supabase

## Migração 017 — regra semanal, geração e importação (passo a passo)

> Faça primeiro num projeto de **homologação** (ou banco descartável) e só depois em produção. Funciona com ou sem a tabela opcional `empresas`.

1. **Backup.** Supabase Dashboard → seu projeto → **Database → Backups**: confirme que existe um backup recente (ou faça `pg_dump` fora do navegador, conforme [Implantação](IMPLANTACAO.md)).
2. **Confirmar as anteriores.** **SQL Editor → New query**, rode `select public.dsr_minimo_mensal('2026-12-20');` (deve dar `7`, migração 013) e `select to_regprocedure('public.configuracao_do_setor()');` (não pode vir vazio, migração 014). Se faltar alguma, aplique antes as pendentes, em ordem (013, 014, 015, 016).
3. **Aplicar a 017.** **SQL Editor → New query**, cole todo o conteúdo de [`sql/017_dsr_semanal_regime.sql`](../sql/017_dsr_semanal_regime.sql) e clique em **Run**. Deve aparecer "Success". Avisos (NOTICE) de "does not exist, skipping" são normais.
   **3b. Conferir lançamentos antigos.** A 017 só valida o que for gravado ou alterado depois dela. Em **SQL Editor → New query**, cole [`sql/verificar_semanas_017.sql`](../sql/verificar_semanas_017.sql) e clique em **Run**. Ele só lê dados. A lista mostra pessoa, equipe e semana (a partir de 16/12/2026) com menos de 2 dias livres para DSR. Corrija essas semanas no calendário ou gere a escala de novo para a equipe. Lista vazia significa que nada precisa ser ajustado.
4. **Conferir a configuração.** No SQL Editor, rode `select regras, feriados from public.config_escala;`. O padrão é `{"regime_dsr": "semanal", "meta_dez_2026": "aviso", "comercio": false, "jornada_min": 480, "dia_inicio_ciclo": 16}`.
5. **Cadastrar feriados estaduais e municipais** (script pronto: [`sql/admin/cadastrar_feriados.sql`](../sql/admin/cadastrar_feriados.sql)). Feriado **sem** `municipio` vale para todos (ex.: 2/7, Feriado estadual). Feriado **com** `municipio` vale só para quem tem esse município no cadastro (coluna Municipio da planilha; maiúsculas e acentos não importam). As datas municipais devem ser confirmadas pelo RH. No SQL Editor:
   ```sql
   update public.config_escala set feriados = '[
     {"data":"2027-07-02","nome":"Feriado estadual"},
     {"data":"AAAA-MM-DD","nome":"Feriado municipal","municipio":"CIDADE B"}
   ]'::jsonb where id = 1;
   ```
   Para acrescentar um feriado sem apagar os outros: `update public.config_escala set feriados = feriados || '[{"data":"AAAA-MM-DD","nome":"Nome","municipio":"CIDADE E"}]'::jsonb where id = 1;`
   Para conferir os municípios cadastrados: `select municipio, count(*) from public.funcionarios group by 1 order by 2 desc;`
6. **Publicar o site.** Faça commit e push dos arquivos (GitHub Pages). Publicar o site não executa SQL, e executar SQL não atualiza o site: os dois passos são necessários.
7. **Importar os funcionários.** Use a planilha **ATIVOS** (.xls ou .xlsx). Ela traz `Acesso` (lido como matrícula), `Nome`, `Função`, `Centro-de-custo`, `SETOR` e `Municipio`, mas **não tem Sexo**.
   - No Excel, acrescente uma coluna com o título `Sexo` e preencha M ou F para cada pessoa. Sem isso, as 199 pessoas aparecem como pendentes e precisam ser marcadas uma a uma na tela. Ninguém é importado sem sexo, porque é ele que bloqueia mulher em dois domingos seguidos.
   - Entre com o **login geral** (importa todos os setores) → **Funcionários → Importar funcionários (.xlsx)** e escolha o arquivo. Um administrador também pode importar, mas só as pessoas do setor do próprio login; as demais aparecem riscadas e não são enviadas. O setor fica exatamente como na coluna SETOR da planilha, por exemplo "CLIENTE A INSTALAÇÃO CIDADE A - RESIDENCIAL". O campo "Prefixo de filial" é opcional e fica vazio.
   - Confira a pré-visualização. Nomes em vermelho já existem em outra equipe e, sem o mesmo Acesso, seriam criados como novos. Depois confirme.
8. **Vincular os logins aos novos setores.** Os setores têm o nome da coluna SETOR da planilha. Cada administrador ou gestor só enxerga e publica o setor do próprio login (migração 014). Use os scripts de [Logins, setores e funcionários](LOGINS_E_GRUPOS.md): `listar_setores.sql` para copiar o nome exato, `criar_login.sql` para um login novo e `transferir_login.sql` para mudar o setor de um login existente.
9. **Testar em homologação.** Em **Gerar escala**, escolha o ciclo **16/12/2026 a 15/01/2027** e "Publicar a partir de" (o padrão é hoje ou o início do ciclo: dias anteriores não são reescritos) e gere (Seg–Sáb) para uma equipe pequena, compare as abas "Só a lei" e "Meta da empresa", publique uma delas e confira em **Table Editor → jornadas**. No calendário, tente lançar Trabalho em 26/12 para alguém com folgas de 16 a 20/12 e trabalho de 21 a 24/12: deve bloquear. Exporte o .xlsx.
10. **Mudanças futuras de regra** (no SQL Editor):
    - Se houver ACT/CCT com regime compensatório: `update public.config_escala set regras = regras || '{"regime_dsr":"compensatorio"}' where id = 1;`
    - Para tornar a meta de dezembro obrigatória: `update public.config_escala set regras = regras || '{"meta_dez_2026":"obrigatoria"}' where id = 1;`
    - Ciclo da escala: do dia 16 ao dia 15 (`"dia_inicio_ciclo":16`). O site usa sempre esse ciclo e não lê a chave; ela vale para as conferências do banco (regime compensatório e regra de DSR por funcionário), então mantenha 16.
    - DSR no ciclo: a fórmula ⌈dias × 2 ÷ 7⌉ só vale no regime compensatório, escolhido em **Gerar escala** para cada geração (migração 027). A chave antiga `dsr_ciclo` não é mais lida.
    - Comércio (domingo a cada 3 semanas): `... || '{"comercio":true}'`. Jornada de 8h24: `... || '{"jornada_min":504}'` (só gera aviso de que depende de negociação).
    - Valores inválidos são recusados pelo banco. A tela relê a configuração em até um minuto ou ao clicar em **Atualizar**.
11. **Reverter, se preciso.** **SQL Editor → New query**, cole [`sql/017_rollback.sql`](../sql/017_rollback.sql) e clique em **Run**. Ele volta ao comportamento da 013 sem apagar funcionários nem jornadas. Restaure o backup do passo 1 somente se dados tiverem sido afetados.

Validado em PostgreSQL 17 descartável, nos schemas completo (001–017) e legado (sem `empresas`): `tests/weekly_dsr.sql`.


Para criar um login, conceder acesso de administrador ou vincular o usuário a uma equipe, consulte [Logins e grupos](LOGINS_E_GRUPOS.md).

## Migração 021 — jornada de horário

1. Confirme com `sql/admin/verificar_migracoes.sql` que a 018 e a 020 estão aplicadas.
2. No **SQL Editor**, execute `sql/021_horario_jornada.sql` inteiro. Ela cria `public.horarios_jornada` (uma linha por funcionário e data de início, em minutos inteiros), as funções `salvar_horario_jornada` e `remover_horario_jornada`, a validação `horario_jornada_erro`, a política de leitura (quem vê o funcionário vê a jornada) e a auditoria.
3. Rode de novo `verificar_migracoes.sql`: a coluna `021_horario_jornada` deve aparecer `true`.
4. Atualize o site. Antes da 021, a tela Jornada funciona só como simulação e a Tabela usa o padrão de 08:24 para todos.

Nenhuma jornada é criada automaticamente: sem cadastro, vale o padrão de 08:24 com 02:00 de almoço. Para desfazer, `sql/021_rollback.sql` remove a tabela e as funções (apaga as jornadas cadastradas; não mexe na escala). Teste em banco descartável: `tests/horario_jornada.sql`, com as migrações 001–021.

## Migração 022 — login geral altera escalas

1. Confirme com `sql/admin/verificar_migracoes.sql` que a 018 está aplicada (a 022 ajusta as funções criadas por ela).
2. No **SQL Editor**, execute `sql/022_geral_altera_escalas.sql` inteiro. O login geral passa a lançar Trabalho/Folga/Feriado (`salvar_jornada`), publicar a escala gerada (`salvar_escala_lote`) e corrigir o lançamento já existente de funcionário desativado, em qualquer setor. Administrador e gestor não mudam.
3. Rode de novo `verificar_migracoes.sql`: a coluna `022_geral_altera_escalas` deve aparecer `true`.
4. Atualize o site (Ctrl+F5). Antes da 022, o site mostra os botões ao login geral, mas o banco recusa a gravação com "Sem permissão".

Para desfazer, `sql/022_rollback.sql` volta ao comportamento anterior (não apaga lançamentos). Teste em banco descartável: `tests/geral_altera_escalas.sql`, com as migrações 001–022.

## Migração 023 — padrão de escala

1. Confirme com `sql/admin/verificar_migracoes.sql` que a 017, a 018 e a 022 estão aplicadas.
2. No **SQL Editor**, execute `sql/023_padrao_escala.sql` inteiro. Ela cria `public.padroes_escala` (um padrão por funcionário: os dias da semana de trabalho, de 1 a 5), a função `salvar_padrao_escala`, a política de leitura (quem vê o funcionário vê o padrão) e a auditoria. A aplicação nos ciclos usa a publicação em lote da 017 (`salvar_escala_lote`).
3. Rode de novo `verificar_migracoes.sql`: a coluna `023_padrao_escala` deve aparecer `true`.
4. Atualize o site (Ctrl+F5). Antes da 023, a tela Padrão mostra o aviso de migração pendente e não salva.

Para desfazer, `sql/023_rollback.sql` remove a tabela e a função (apaga os padrões; não mexe na escala já publicada). Teste em banco descartável: `tests/padrao_escala.sql`, com as migrações 001–023.

## Migração 024 — DSR por ciclo (9 no ciclo, em qualquer dia)

1. Confirme com `sql/admin/verificar_migracoes.sql` que a 017 está aplicada.
2. No **SQL Editor**, execute `sql/024_dsr_ciclo.sql` inteiro. Ela aceita `regime_dsr = 'ciclo'`, troca a função do gatilho `validar_dsr_mensal_trigger` e já liga o regime (`regras || '{"regime_dsr":"ciclo"}'`).
3. Neste regime, a partir do ciclo que começa em 16/12/2026, o banco bloqueia o lançamento que deixaria o ciclo (16 a 15) com menos de ⌈dias × 2 ÷ 7⌉ dias disponíveis para DSR (31 dias → 9). Não há mínimo por semana. Sete dias seguidos continuam bloqueados.
4. Rode de novo `verificar_migracoes.sql`: a coluna `024_dsr_ciclo` deve aparecer `true`. Atualize o site (Ctrl+F5); o Gerar escala mostra "Regime: Por ciclo".

Para voltar à regra semanal, `sql/024_rollback.sql` restaura a função da 017 e grava `regime_dsr = semanal` (não mexe na escala já publicada).

## Migração 025 — gestores que dividem a equipe

1. Confirme com `sql/admin/verificar_migracoes.sql` que a 018, a 019 e a 022 estão aplicadas.
2. No **SQL Editor**, execute `sql/025_gestores_compartilhados.sql` inteiro. Ela cria `public.gestores_compartilhados` (o gestor X também vê os funcionários do gestor Y) e a função `acessa_gestor`, usada nas permissões de ver e alterar funcionários e no cadastro.
3. Execute `sql/admin/compartilhar_gestores.sql` com uma linha por gestor do grupo. Ele grava as duas direções, e todos do grupo passam a ver a soma das equipes.
4. Rode de novo `verificar_migracoes.sql` (coluna `025_gestores_compartilhados` = `true`). Os gestores atualizam o site (Ctrl+F5).

Para desfazer, `sql/025_rollback.sql` volta cada gestor a ver só a própria equipe e apaga os compartilhamentos.

## Migração 027 — regra de DSR por funcionário (Gerar escala)

1. Confirme com `sql/admin/verificar_migracoes.sql` que a 017 e a 026 estão aplicadas.
2. No **SQL Editor**, execute `sql/027_regime_dsr_funcionario.sql` inteiro. Ela cria `public.regime_dsr_funcionario` (regra de cada funcionário em cada ciclo: `semanal` ou `compensatorio`), a função `definir_regime_dsr` (quem lança escala grava a regra dos seus funcionários) e troca a função do gatilho `validar_dsr_mensal_trigger`, que passa a conferir cada lançamento pela regra do funcionário no ciclo da data.
3. Sem registro para o funcionário no ciclo, vale o `regime_dsr` da `config_escala`, como antes. Não regrava jornadas.
4. Rode de novo `verificar_migracoes.sql` (coluna `027_regime_dsr_funcionario` = `true`) e atualize o site (Ctrl+F5). Em **Gerar escala**, cada modalidade tem a **Regra de DSR**: *2 folgas por semana* ou *Regime compensatório*. Ao publicar, a regra escolhida fica gravada para os funcionários publicados naquele ciclo.

Sem a 027, o site só publica com a regra da configuração (com `regime_dsr = semanal`, só *2 folgas por semana*) e avisa para rodar a migração. Para desfazer, `sql/027_rollback.sql` restaura a função da 024 e apaga as regras gravadas (não mexe na escala publicada). Teste em banco descartável: `tests/regime_dsr_funcionario.sql`, com as migrações 001–027.

## Migração 028 — ciclo no mês do calendário (desfeita: o ciclo é de 16 a 15)

A empresa manteve o ciclo **do dia 16 ao dia 15 do mês seguinte**. O site usa sempre esse ciclo (não lê `dia_inicio_ciclo`). Não aplique a `sql/028_ciclo_mes_calendario.sql`; se ela já foi aplicada:

1. No **SQL Editor**, execute `sql/028_rollback.sql` inteiro. Ele grava `dia_inicio_ciclo = 16` em `config_escala` e devolve as funções da 027 (`inicio_ciclo_dsr`, `definir_regime_dsr` e o gatilho `validar_dsr_mensal_trigger`). Não mexe na escala publicada.
2. Rode `sql/admin/verificar_migracoes.sql`: a coluna `028_ciclo_mes_calendario` passa a `false` (o esperado) e a `027_regime_dsr_funcionario` continua `true`. Confira também `select regras->>'dia_inicio_ciclo' from public.config_escala;` = `16`.
3. Atualize o site (Ctrl+F5). Em **Gerar escala**, o aviso vermelho "Banco com o ciclo no mês do calendário" some.
4. Regras de DSR gravadas por mês enquanto a 028 valia (ciclo começando no dia 1º) ficam na tabela, mas deixam de valer: escolha a regra de novo ao publicar o ciclo.

Enquanto o rollback não for rodado, o banco confere o regime compensatório e a regra de DSR por funcionário no mês do calendário, e o Gerar escala mostra o aviso.

## Migração 029 — leitura mais rápida dos lançamentos

Corrige o erro **"canceling statement due to statement timeout"** ao abrir a escala ("Não foi possível carregar a escala"). A regra de acesso da tabela `jornadas` (018) conferia a permissão em cada lançamento; com muitos funcionários e semanas de escala, a leitura passava do tempo máximo do Supabase. A 029 monta a lista de funcionários que o login pode ver uma vez por consulta (`funcionarios_visiveis`, com a mesma regra `pode_ver_funcionario`) e cada lançamento só confere se o funcionário está nessa lista.

1. No **SQL Editor**, execute `sql/029_leitura_rapida_jornadas.sql` inteiro (precisa da 025). Não altera dados nem as rotinas de gravação.
2. Rode `sql/admin/verificar_migracoes.sql`: a coluna `029_leitura_rapida_jornadas` fica `true`.
3. Abra o site e confira a escala com um login de cada tipo que vocês usam: cada um vê os mesmos funcionários de antes.

Medição num banco de teste com 480 funcionários fictícios e 7 semanas de escala (23.520 lançamentos): o login geral passou de 6 a 15 segundos para menos de 0,6 segundo, e o gestor, de 6 a 9 segundos para menos de 0,4 segundo, com exatamente os mesmos lançamentos. Para desfazer: `sql/029_rollback.sql`.

## Migração 030 — banco só com 2 folgas por semana

Corrige o erro **"Bloqueado: no regime compensatório, o ciclo de 16/12/26 a 15/01/27 precisa de 9 DSR (dias do ciclo × 2 ÷ 7, arredondado para cima, em qualquer dia)"** ao publicar ou lançar a escala. A regra da empresa é **2 folgas em cada semana de segunda a domingo**. O site já usava só essa regra, mas o banco ainda cobrava o mínimo do ciclo do regime compensatório em dois casos: quando a `config_escala` estava com `regime_dsr` compensatório, ou quando o funcionário tinha a regra "compensatório" gravada no ciclo (migração 027).

1. No **SQL Editor**, execute `sql/030_so_2_folgas_por_semana.sql` inteiro. Pode rodar mais de uma vez e não altera lançamentos.
2. Rode `sql/admin/verificar_migracoes.sql`: a coluna `030_so_2_folgas_por_semana` fica `true`.
3. Publique de novo a escala que deu o erro.

Depois dela, o banco cobra 2 DSR em cada semana de segunda a domingo e nunca o mínimo do ciclo, mesmo com registros antigos de "compensatório" (eles ficam guardados, sem efeito). A `config_escala` fica com `regime_dsr = semanal` e `meta_dez_2026 = off`, e o aviso "Banco com outra regra de DSR" some do Gerar escala. Para desfazer: `sql/030_rollback.sql` (a `config_escala` não volta sozinha).

## Migração 031 — no máximo 2 DSR por semana

A regra da empresa é **2 folgas em cada semana de segunda a domingo, nem mais nem menos**. O banco já cobrava o mínimo de 2. Esta migração passa a recusar a 3ª folga na mesma semana, a partir da semana de 14/12/2026. Feriado não trabalhado e férias não contam como folga.

1. No **SQL Editor**, execute `sql/031_maximo_2_dsr_semana.sql` inteiro. Pode rodar mais de uma vez e não altera lançamentos.
2. Rode `sql/admin/verificar_migracoes.sql`: a coluna `031_maximo_2_dsr_semana` fica `true`.

A conferência acontece no fim de cada gravação. Por isso, ao publicar pelo Gerar escala, trocar o dia da folga (um dia vira trabalho e outro vira folga) funciona normalmente. Na tela, para mudar o dia de uma folga numa semana que já tem 2, limpe ou troque antes uma delas. Semanas que já têm 3 folgas continuam como estão, mas aparecem na tabela "Regras quebradas", e o banco recusa uma nova folga nelas. Para desfazer: `sql/031_rollback.sql`.

## Migração 032 — semana de 14 a 20/12 inteira no banco

Até a 031, na semana de 14 a 20/12/2026 o banco contava só os dias a partir de 16/12. O site conta a semana inteira, de segunda a domingo. Por isso uma folga lançada em 14 ou 15/12 não valia para o banco, e a publicação parava com "Bloqueado: a semana de 16/12/26 a 20/12/26 precisa de 2 DSR ... Restariam 1 dias para DSR".

1. No **SQL Editor**, execute `sql/032_semana_desde_14_12.sql` inteiro. Pode rodar mais de uma vez e não altera lançamentos.
2. Rode `sql/admin/verificar_migracoes.sql`: a coluna `032_semana_desde_14_12` fica `true`.
3. Publique de novo a escala que tinha falhado. O que já foi gravado continua.

Para desfazer: `sql/032_rollback.sql`, que volta à função da 028.

## Migração 033 — cidade no cadastro do funcionário

1. Confirme com `sql/admin/verificar_migracoes.sql` que a 025 está aplicada. A 017 criou a coluna `municipio`.
2. No **SQL Editor**, execute `sql/033_municipio_no_cadastro.sql` inteiro. Ela troca `salvar_funcionario` por uma versão com o parâmetro `p_municipio`, o último e opcional. Sem esse parâmetro, a cidade fica como está; com texto vazio, o funcionário fica sem cidade.
3. Rode de novo `verificar_migracoes.sql`: a coluna `033_municipio_no_cadastro` fica `true`. Depois atualize o site (Ctrl+F5). Em **Funcionários → Editar**, o campo **Cidade** passa a ser gravado.

Sem a 033, o cadastro continua salvando normalmente enquanto a cidade não é alterada; ao mudar a cidade, o site pede esta migração. Para desfazer, execute `sql/033_rollback.sql`. As cidades já gravadas continuam no cadastro.

## Migração 034 — login da diretoria

1. No **SQL Editor**, execute `sql/034_login_diretoria.sql` inteiro. Ela acrescenta o perfil `diretoria`, que lê todos os setores como o gerente e não grava nada. Pode rodar mais de uma vez.
2. Rode `sql/admin/verificar_migracoes.sql`: a coluna `034_login_diretoria` fica `true`.
3. Crie o login com `sql/admin/criar_login_diretoria.sql`. O passo a passo está em `docs/LOGINS_E_GRUPOS.md`.

Para desfazer: troque antes o perfil dos logins da diretoria e rode `sql/034_rollback.sql`.

## Correção de erro `column "empresa_id" does not exist`

Se os scripts 007–010 já foram aplicados, mas gravar uma jornada apresenta esse erro, execute **somente `sql/011_compatibilidade_banco_legado.sql`**, inteiro, no SQL Editor. Ele corrige funções para funcionar com ou sem a estrutura opcional de empresa/horários. Não adiciona colunas, não troca de banco e não regrava funcionários ou jornadas. Depois, atualize o site e repita a operação. Não é necessário reaplicar os scripts de criação de tabelas para resolver esse erro.

O teste `tests/legacy_schema_compat.sql` é exclusivo para banco descartável e não deve ser executado em produção.

1. Crie uma conta em [Supabase](https://supabase.com/dashboard) e escolha **New project**. Escolha organização, nome, região e senha forte do banco. Guarde essa senha fora do repositório.
2. Após a criação, abra **Project Settings → API Keys**. Copie a **Project URL** e a **publishable key** (`sb_publishable_...`). Em instalações com painel antigo, a chave `anon` pública pode existir, mas prefira a publicável. Jamais copie `secret`, `service_role`, senha do banco ou token de usuário para o código.
3. Edite somente `js/config.js`: defina `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` como strings. Esses valores são públicos; a segurança dos dados depende das políticas do banco.
4. Em **SQL Editor → New query**, execute as migrações numeradas de 001 a 023 em ordem num projeto vazio. Em uma instalação existente, execute apenas as pendentes. A 014 isola os setores, a 015 e a 016 criam o login geral e a 017 aplica a regra legal sem ACT/CCT (2 DSR em cada semana), cria `config_escala` e as funções de publicação e importação: veja o passo a passo acima. Reexecutar a 007 ou a 009 depois disso reinstala regras antigas.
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
