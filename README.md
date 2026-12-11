# Controle de Escalas e DSR

Planejamento de trabalho, folgas e descanso semanal remunerado (DSR), com calendário mensal e semanal, cadastro de funcionários e validação das alterações no Supabase.

**Stack:** HTML, CSS e JavaScript em módulos; Supabase Auth e PostgreSQL. O frontend é estático, sem etapa de build.

> O isolamento dos setores requer a 014; o login geral, a 015 e a 016; o gestor por matrícula, a 018; o cadastro de funcionários pelo gestor, a 019; o login gerente, a 020; a jornada de horário, a 021; o login geral alterando escalas, a 022; o padrão de escala, a **023**; o DSR por ciclo (9 no ciclo, sem mínimo por semana), a **024**; gestores que dividem a equipe, a **025**. A regra semanal de DSR sem ACT/CCT, a geração automática e a importação da planilha de ativos requerem a **017** ([passo a passo](docs/CONFIGURACAO_SUPABASE.md#migração-017--regra-semanal-geração-e-importação-passo-a-passo)). Publicar o site não executa o SQL no Supabase.

## Documentação

| Preciso de… | Consulte |
| --- | --- |
| Entender DSR, feriados, bloqueios e referências legais | [Guia operacional e legal](docs/GUIA_OPERACIONAL_E_LEGAL.md) |
| Conferir a implementação da transição 5×2 | [DSR mensal e transição](docs/DSR_5X2.md) |
| Preparar banco, contas e equipes (inclui o passo a passo da 017) | [Configuração do Supabase](docs/CONFIGURACAO_SUPABASE.md) |
| Cadastrar feriados estaduais e municipais (pendente após a 017) | [Feriados da empresa](#feriados-da-empresa-pendente-após-aplicar-a-017) e [`sql/admin/cadastrar_feriados.sql`](sql/admin/cadastrar_feriados.sql) |
| Publicar e manter a instalação | [Implantação, backup e manutenção](docs/IMPLANTACAO.md) |
| Segurança do repositório público (o que pode e o que nunca pode ser publicado) | [Segurança](SECURITY.md) |
| Consultar validações técnicas | [Regras de negócio](docs/REGRAS_DE_NEGOCIO.md) e [matriz de homologação](tests/VALIDACAO_SUPABASE.md) |
| Ver o histórico | [Atualizações](UPDATES.md) |

## Recursos

- **Mensal:** nomes completos de todas as pessoas em Trabalho, Folga, Descanso e Feriado não trabalhado. Células crescem conforme a equipe.
- **Semanal:** uma linha por funcionário; no celular, lista organizada por dia. A semana começa na segunda e termina no domingo.
- **Resumo individual:** dias trabalhados, dias sem trabalho, folgas, motivos de descanso, feriados não trabalhados e situação do DSR mensal.
- **Feriados:** somente nacionais, com nome e fundo próprio. Sábados e domingos recebem destaque suave.
- **Funcionários:** cadastro, edição, cargos adicionais, desativação e reativação, preservando histórico.
- **Gerar escala:** importa a planilha de ativos (.xlsx/.xls, formato ATIVOS), gera o ciclo para os funcionários escolhidos nos filtros Funcionário, Função, Setor e Gestor (cada um aceita 1 ou mais opções marcadas, e eles se ajustam entre si) conforme o modelo de operação (Seg–Sex, Seg–Sáb rotativa, Seg–Dom contínua ou personalizado), confere as regras, permite ajuste por clique, compara "Só a lei" × "Meta da empresa" em dezembro/2026, exporta .xlsx e publica no banco. Gestor e administrador publicam no próprio escopo; o login geral gera, exporta, importa e publica em qualquer setor (migração 022).
- **Filtro de DSR:** na página de escalas, mostra todos, só quem falta ajustar o DSR do ciclo ou só quem está em dia. Na Tabela, quem falta ajustar aparece sempre primeiro.
- **Extrações (.xlsx):** na página de escalas, Escala do ciclo e Resumo de DSR do ciclo exibido, com os filtros de gestor e funcionário; em Funcionários, a lista filtrada. Todas trazem as colunas de jornada (jornada, almoço, entrada, início e término do almoço, saída e vigência). Formatadas como tabela do Excel. Administrador, gestor, gerente e geral.
- **Jornada de horário:** tela **Jornada** para todos os perfis. Informe a jornada diária, a duração do almoço, a entrada e o início do almoço; o término do almoço e a saída são calculados na hora (saída = entrada + jornada + almoço; o almoço não conta como hora trabalhada). Padrão: 08:24 de jornada e 02:00 de almoço. Acima de 08:24 (limite da escala 5×2 a partir de 16/12/2026) o salvamento é permitido, com aviso. A lista tem filtros de **nome** (ou matrícula), **função**, **setor** (o centro de custo da planilha) e **gestor**, que se ajustam entre si. Aplica a um ou vários funcionários a partir de uma data (hoje ou depois): os dias anteriores mantêm a jornada da época. Na aba **Tabela**, a coluna **JORNADA** mostra a jornada de cada pessoa no ciclo, e as extrações .xlsx trazem as colunas de jornada. Gravam: login geral, administrador (próprio setor) e gestor (seus funcionários); gerente e funcionário consultam e simulam. Requer a migração 021.
- **Padrão de escala:** tela **Padrão** (gestor, administrador e geral). Marque em quais dias da semana cada funcionário trabalha (de 1 a 5 dias, por causa dos 2 DSR da escala 5×2), para um ou vários de uma vez; a lista tem os mesmos filtros da Jornada (nome, função, setor e gestor). O botão **Aplicar nos próximos 3 ciclos** preenche os 3 ciclos seguintes ao atual com esse padrão, **só nos dias ainda sem lançamento**. Ajustes automáticos, sempre para mais descanso: feriado vira feriado não trabalhado, mulher não trabalha 2 domingos seguidos, homem folga um domingo a cada 4 (comércio: 3) e a semana que ficaria com menos de 2 DSR ganha folga. Antes de publicar, a escala é conferida com as mesmas regras do Gerar escala; quem tem conflito com lançamentos já feitos fica de fora e aparece na tela. Requer a migração 023.
- **Dias fixos (página Escalas):** botão **Dias fixos** para gestor, administrador e geral. Selecione um ou vários funcionários (filtros de nome, função, setor e gestor), marque os dias da semana de trabalho (mesma semana sempre) ou marque os dias do ciclo inteiro, o mês do dia 1º ao último dia (ou copie do que já está lançado num ciclo) e grave nos ciclos seguintes ao atual (1 a 12, começa em 3), **substituindo o que já estiver lançado** nesses dias. Tem prioridade sobre a tela Padrão, que só preenche dias vazios. Mesmos ajustes automáticos e a mesma conferência de regras; antes de gravar, mostra quantos dias serão substituídos e pede confirmação. Opcionalmente salva os mesmos dias como padrão do funcionário. Sem migração nova (usa a 017 e, para salvar o padrão, a 023).
- **Limpar escala (página Escalas):** botão **Limpar escala**, para os mesmos perfis. Selecione os funcionários e o período (de hoje em diante; até 366 dias) e apague os lançamentos de Trabalho, Folga e Feriado desses dias, que ficam sem marcação. Dias passados não são apagados. Pede confirmação com a quantidade de lançamentos.
- **Proteção de edição:** permissões por perfil/equipe, conferência de versão e auditoria no banco.

Nesta versão não há tela de Administração/Configurações. O regime de DSR e os feriados da empresa ficam em `public.config_escala`, alterada pelo SQL Editor. A exportação é em .xlsx, na tela Gerar escala.

## Uso diário

1. Entre com uma conta autorizada. Não há cadastro público de usuários.
2. Abra **Escalas**, selecione Mensal ou Semanal e navegue pelas datas. **Hoje** retorna ao período atual.
3. No mês, clique no dia para consultar a equipe daquela data. Na semana, clique na célula para consultar o funcionário da linha.
4. Escolha **Trabalho**, **Folga** ou **Remover**, conforme as permissões. Folga marcada em feriado é exibida como feriado não trabalhado e soma zero DSR.
5. Confira o resumo de DSR e os avisos antes de considerar a escala concluída.
6. Use **Funcionários → Novo funcionário** para cadastrar pessoas, caso seu perfil seja Administrador.

Após uma gravação, os dados são recarregados. A aba visível também sincroniza a cada 60 segundos, ao voltar para ela e pelo botão **Atualizar**. Alterações simultâneas no mesmo registro geram conflito de versão para revisão.

## Situações e contagem

| Situação | Origem | Soma DSR? | Soma dia sem trabalho? |
| --- | --- | --- | --- |
| Trabalho | Lançamento gravado | Não | Não |
| Folga | Lançamento gravado | Sim, fora de feriado | Sim |
| Descanso obrigatório | Cálculo da escala | Sim, fora de feriado | Sim |
| Feriado não trabalhado | Folga registrada ou descanso obrigatório calculado em feriado | Não | Sim |
| Apenas o feriado no cabeçalho | Calendário nacional | Não | Não |
| Vazio sem descanso calculado | Nenhum lançamento | Não | Não confirmado |

Dois motivos de descanso no mesmo dia não duplicam o total. **9 DSR + 1 feriado não trabalhado em outra data = 10 dias sem trabalho**. Se um dos nove descansos cair em feriado, o total será 8 DSR e 9 dias sem trabalho.

O descanso calculado não grava uma folga no banco. Ele pode mudar quando a escala muda. Nos dias de descanso calculado ou de exceção, a interface desabilita o lançamento de Folga porque o estado já está indicado; registros antigos podem ser corrigidos.

## Regra de DSR aplicada

Sem acordo ou convenção coletiva, a partir de 16/12/2026 vale a **Portaria MTE 2.041/2026, art. 4º, § 1º**: "Os dois dias de repouso serão concedidos em cada semana de trabalho, ressalvado o regime compensatório". O regime fica em `public.config_escala` (migração 017):

| Configuração | Exigência | Quando usar |
| --- | --- | --- |
| `regime_dsr = semanal` (padrão) | 2 DSR em cada semana de segunda a domingo; na semana de 14 a 20/12/2026, entre 16 e 20/12 | Sem ACT/CCT |
| `regime_dsr = ciclo` (migração 024) | ⌈dias do ciclo × 2 ÷ 7⌉ DSR no ciclo (o mês; 31 dias → 9; dezembro/2026, de 16 a 31 → 5), em qualquer dia, sem mínimo por semana | Decisão da empresa |
| `regime_dsr = compensatorio` | Média mensal: dias × 2 ÷ 7, arredondado para cima (8 ou 9); dezembro/2026 1 + 1 + 5 | Somente com ACT/CCT (art. 4º, §§ 3º e 4º) |
| `meta_dez_2026 = aviso` (padrão), `obrigatoria` ou `off` | Meta interna de 1 + 1 + 5 DSR em dezembro/2026, por cima da regra semanal | Política da empresa; a Portaria não tem regra proporcional |

**Feriados municipais por pessoa:** o cadastro guarda o município (coluna Municipio da planilha de ativos). Um feriado cadastrado com município vale só para quem trabalha lá; sem município, vale para todos.

**Ciclo da escala: o mês do calendário, do dia 1º ao último dia** (migração 028; `dia_inicio_ciclo = 1` em `config_escala`). Dezembro/2026 é o mês da transição: de 1 a 15/12 vale a regra antiga e as regras do ciclo contam de 16 a 31/12. Gerar escala, exportação, publicação e análise individual trabalham por ciclo. O gerador fecha cada pessoa com o alvo da **Regra de DSR** escolhida: *2 folgas por semana* = 1 folga por sábado e por domingo do mês (janeiro/2027: 10; fevereiro/2027: 8; dezembro/2026, de 16 a 31: 4); *Regime compensatório* = ⌈dias × 2 ÷ 7⌉ (31 dias → 9; 28 → 8; dezembro/2026 → 5). O que o banco bloqueia na regra de 2 folgas por semana continua sendo 2 DSR em cada semana de segunda a domingo.

Até 15/12/2026 continua a meta histórica de 4 DSR por mês. Em todos os casos, sete dias seguidos são bloqueados, mulheres não trabalham dois domingos seguidos e feriado não conta como DSR. Homens recebem aviso no 4º domingo seguido trabalhado (3º no comércio).

**Por que a regra mudou.** Contar apenas o total do período aceitava semanas sem DSR. Por exemplo: 5 folgas de 16 a 20/12 e trabalho de 21 a 31/12, com o Natal interrompendo a sequência. Também bloqueava o seg–sex legal, que tem 4 DSR em 16–31/12 porque as folgas de 2 e 3/1 pertencem à semana seguinte. Detalhes em [DSR mensal e transição](docs/DSR_5X2.md).

### Por que uma data sem aviso pode bloquear Trabalho?

O calendário mostra o ciclo anterior à data. Ao tentar lançar Trabalho, a validação considera também os trabalhos posteriores: preencher um intervalo pode unir duas sequências.

Exemplo da Lara: Trabalho em **16–19/11 e 21–23/11**. Trabalhar também no dia 20 produziria **oito dias seguidos, de 16 a 23**, apesar das folgas em 14 e 24. Se o dia 22 for descanso, trabalhar no dia 20 poderá formar apenas seis dias, de 16 a 21, desde que as demais regras sejam atendidas.

## Feriados da empresa (pendente após aplicar a 017)

> **A fazer:** depois de aplicar a migração 017 no Supabase, conferir a configuração e cadastrar os feriados estaduais e municipais. Sem isso, só os feriados nacionais são considerados. Script pronto: [`sql/admin/cadastrar_feriados.sql`](sql/admin/cadastrar_feriados.sql).

1. Conferir a configuração (**SQL Editor → New query → Run**):

   ```sql
   select regras, feriados from public.config_escala;
   ```

   O padrão esperado é `regime_dsr: semanal`, `meta_dez_2026: aviso` e `dia_inicio_ciclo: 1` (depois da migração 028).

2. Cadastrar os feriados (datas municipais confirmadas pelo RH):

   ```sql
   update public.config_escala set feriados = '[
     {"data":"2027-07-02","nome":"Feriado estadual"},
     {"data":"AAAA-MM-DD","nome":"Feriado municipal","municipio":"CIDADE B"}
   ]'::jsonb where id = 1;
   ```

   Feriado **sem** `municipio` vale para todos; **com** `municipio`, vale só para quem trabalha lá (conforme a coluna `municipio` do cadastro, importada da planilha de ativos; maiúsculas e acentos não importam). Feriado não conta como DSR.

3. Para acrescentar um feriado sem apagar os outros:

   ```sql
   update public.config_escala
   set feriados = feriados || '[{"data":"AAAA-MM-DD","nome":"Nome do feriado","municipio":"CIDADE E"}]'::jsonb
   where id = 1;
   ```

O banco recusa datas fora do formato `AAAA-MM-DD`, nome vazio ou município vazio. A tela relê a configuração em até um minuto ou ao clicar em **Atualizar**.

## Acesso e cargos

[Comandos SQL para cadastrar logins e vincular setores](docs/LOGINS_E_GRUPOS.md).

| Perfil de acesso | Permissões |
| --- | --- |
| Administrador | Consulta e altera as jornadas do próprio setor e importa a planilha de ativos; no site, não cadastra nem edita funcionários (só o login geral) |
| Gestor | Consulta e altera jornadas **somente dos funcionários ligados a ele** (migração 018), em qualquer setor. No site, não cadastra nem edita funcionários (só o login geral); não troca o gestor de ninguém |
| Funcionário (`funcionario`; legado `visualizacao`) | Consulta as equipes autorizadas |
| Gerente (`gerente`, migração 020) | Consulta escalas e análise de todos os setores e gestores, com filtro por um ou mais gestores na página de escalas; não altera escalas nem cadastra |
| Geral (`geral`) | Consulta todos os setores e é o **único perfil que cadastra e edita funcionários no site**, em qualquer setor. Com a migração 022, altera escalas como o administrador (lança, publica e corrige o histórico de desativados), em qualquer setor |

Perfil de acesso e cargo são campos diferentes. O cadastro oferece **Despachante, Supervisor, Coordenador e Analista**, com opção para outros cargos. Funcionários legados sem setor precisam ser classificados pelo operador do banco para aparecer na escala.

Podem existir vários administradores, cada um com sua própria conta no Supabase Auth e perfil ativo em `public.perfis`. Criar contas, promover Gestor a Administrador e atribuir equipes são operações feitas no Supabase, conforme o guia de configuração.

## Executar localmente

**Requisitos:** projeto Supabase configurado, servidor HTTP local e acesso à CDN do SDK. Node.js é necessário para os testes, não para compilar a aplicação.

1. Siga o [guia de configuração](docs/CONFIGURACAO_SUPABASE.md). Em banco novo, aplique as migrações **001 a 023**, na ordem. Em instalações existentes, execute as pendentes. A 017 aplica a regra semanal sem ACT/CCT e cria a configuração, a publicação em lote e a importação de funcionários.
2. Configure a URL e a **chave publicável** em `js/config.js`. Nunca inclua senha de banco ou chave `service_role` no frontend.
3. Crie a conta inicial no Supabase Auth e seu perfil Administrador.
4. Inicie um servidor na raiz:

   ```bash
   python -m http.server 8000
   ```

5. Abra `http://localhost:8000/`, entre e confira cadastro e lançamento diário.

Para GitHub Pages ou outro host estático, siga [Implantação](docs/IMPLANTACAO.md). Configure a URL de redirecionamento no Supabase Auth para recuperação de senha. Mantenha as versões dos arquivos no HTML/imports atualizadas para evitar cache antigo.

## Dados e segurança

```text
Navegador → Supabase Auth → perfil ativo → RLS por equipe → leitura
Alteração → RPC → permissão + versão + regras → gravação + auditoria
```

Funcionários, jornadas e perfis são persistidos no Supabase. Atualizar o frontend conserva os registros quando a configuração aponta para o mesmo projeto. Scripts de migração são aplicados separadamente; faça backup antes de executá-los.

A auditoria fica no banco, sem tela própria nesta versão. Os utilitários legados de CSV/migração permanecem no repositório, sem controles na interface atual.

**Uma empresa por projeto Supabase:** `empresa_id` prepara a estrutura, mas não garante isolamento de vários clientes no mesmo banco. Essa evolução exige revisar políticas RLS, RPCs, chaves e auditoria, além de testes de isolamento.

## Verificação

```bash
npm test
```

A suíte cobre sequências de trabalho, domingos, correções retroativas, DSR semanal e mensal, transição, feriados, contagem sem duplicidade, o gerador de escala (três modelos, metas e ajustes manuais), a importação da planilha, a exportação e os utilitários legados.

Testes SQL em PostgreSQL descartável: a cadeia legada `dsr_mensal.sql` → `sex_rest_rules.sql` → `legacy_schema_compat.sql` → `monthly_compensation.sql` → `weekly_dsr.sql` (migração 017 sem setores), e no schema completo 001–017 `acesso_por_setor.sql`, `login_geral.sql` e `escala_por_setor.sql`; com 001–021, `horario_jornada.sql` (jornada de horário); com 001–022, `geral_altera_escalas.sql`; com 001–023, `padrao_escala.sql`.

`tests/dsr_mensal.sql` cria tabelas, funções e roles de teste: **execute apenas em banco descartável vazio**. A validação completa de RLS, permissões e concorrência no Supabase de homologação continua necessária, conforme a [matriz](tests/VALIDACAO_SUPABASE.md).

## Estrutura

| Caminho | Responsabilidade |
| --- | --- |
| `index.html`, `css/`, `assets/` | Interface e identidade visual |
| `js/app.js`, `js/calendar-state.js` | Navegação, calendários e edição |
| `js/rules.js` | Dias consecutivos, domingos e avisos |
| `js/schedule-policy.js`, `js/monthly-dsr.js` | Datas de transição e DSR |
| `js/holidays.js`, `js/monthly-summary.js` | Feriados nacionais e da empresa; totais |
| `js/scheduler.js` | Gerador e conferência da escala (módulo puro) |
| `js/generator-page.js`, `js/roster-import.js`, `js/xlsx-export.js` | Tela Gerar escala, leitura da planilha de ativos e exportação .xlsx |
| `js/extracoes.js` | Extrações formatadas (.xlsx) da página de escalas e de funcionários |
| `js/jornada-horario.js`, `js/jornada-page.js` | Regras de cálculo e validação da jornada de horário (módulo puro) e tela Jornada |
| `js/padrao-escala.js`, `js/padrao-page.js` | Padrão de escala por funcionário e projeção nos próximos ciclos (módulo puro) e tela Padrão |
| `js/escala-fixa.js` | Dias fixos e Limpar escala da página Escalas: sobrescreve ou apaga os lançamentos dos selecionados |
| `js/filtros-funcionarios.js` | Filtros de nome, função, setor e gestor das telas Jornada e Padrão, que se ajustam entre si |
| `js/data.js`, `js/config.js`, `js/settings.js` | Supabase e parâmetros |
| `sql/001_…` a `sql/023_…`, `sql/017_rollback.sql`, `sql/021_rollback.sql` a `sql/023_rollback.sql`, `sql/verificar_semanas_017.sql` | Schema, permissões, auditoria, validações, reversão da 017 e conferência de semanas antigas |
| `docs/`, `tests/` | Guias, fontes e testes |

O HTML original com dados de demonstração permanece fora do versionamento.
