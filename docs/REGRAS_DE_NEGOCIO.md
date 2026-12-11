# Regras de lançamento na escala

> **Decisão da empresa (11/12/2026):** o site usa só a regra de **2 folgas por semana** (segunda a domingo), a partir da segunda-feira **14/12/2026**. O primeiro ciclo vai da segunda 14/12/2026 a 15/01/2027; o anterior, de 16/11 a 13/12/2026 (o domingo 13/12 fecha a semana de 07 a 13/12, da regra antiga); os seguintes, do dia 16 ao dia 15. São no máximo 2 folgas por semana (migração 031), e o filtro "Semana sem 2 DSR" da página de escalas mostra quem precisa de ajuste. O regime compensatório (dias × 2 ÷ 7, arredondado para cima) e a meta de dezembro (1 + 1 + 5) não são usados: o Gerar escala não oferece mais essas opções e a página de escalas ignora a regra gravada por funcionário. O banco (gatilho da migração 027) continua conferindo a semana a partir de 16/12, então em 14 e 15/12 só o site cobra. As seções abaixo descrevem também as opções que continuam no código e no banco.

## Quando Trabalho é permitido

**Sem ACT/CCT (padrão):** a partir de 16/12/2026, cada semana de segunda a domingo precisa de 2 DSR (Portaria MTE 2.041/2026, art. 4º, § 1º). O sexto dia de trabalho na mesma semana é bloqueado. Quando só restam dois dias livres na semana, eles aparecem como **Descanso obrigatório (↻ 5×2)**.

**Com ACT/CCT (`regime_dsr = compensatorio`):** a semana pode ter seis dias de trabalho, desde que a meta mensal seja cumprida.

**Por ciclo (`regime_dsr = ciclo`, migração 024):** sem mínimo por semana. Cada ciclo de 16 a 15 precisa de ⌈dias do ciclo × 2 ÷ 7⌉ DSR (31 dias → 9; 28 dias → 8), em qualquer dia. A semana pode ter seis dias de trabalho (fica só o aviso). Trabalho é bloqueado quando deixaria o ciclo com menos dias livres do que o mínimo; quando os dias livres do ciclo são exatamente o mínimo, eles aparecem como descanso obrigatório.

Em todos os regimes, sete dias seguidos são bloqueados. Ao inserir Trabalho entre lançamentos já existentes, o sistema conta as datas consecutivas dos dois lados. Folga, descanso ou uma interrupção nos lançamentos quebra a sequência, e a contagem atravessa meses e anos.

| Escala existente | Tentativa | Sem ACT/CCT | Com ACT/CCT |
| --- | --- | --- | --- |
| Trabalho de segunda a sexta (04 a 08/01/27) | Trabalho no sábado 09/01 | Bloqueado: a semana ficaria com 1 dia livre | Permitido |
| Folgas de 16 a 20/12/26 e trabalho de 21 a 24/12 | Trabalho em 26/12 | Bloqueado: semana de 21 a 27/12 sem 2 DSR | Permitido se a meta do mês couber |
| Trabalho de 13 a 17/12/26 e também em 19/12 | Trabalho em 18/12 | Bloqueado: sete dias seguidos | Bloqueado: sete dias seguidos |

## Domingos, DSR e feriados

Para funcionárias, o sistema impede trabalho em dois domingos consecutivos, inclusive na virada do mês (CLT, art. 386). Para homens, a partir de 16/12/2026, aparece um **aviso** no 4º domingo seguido trabalhado (3º no comércio), sem bloqueio (Portaria, art. 5º, §§ 4º e 5º). Esse aviso não impede lançar Folga para corrigir.

**1 DSR em domingo por ciclo:** a partir de 16/12/2026, todo funcionário tem pelo menos 1 DSR num domingo em cada ciclo (16 ao 15). Esse domingo faz parte dos DSR do ciclo (não é folga a mais) e feriado não conta. Vale para as duas modalidades do Gerar escala e aparece como erro na conferência de qualquer escala (`validateSchedule`); quem está de férias em todos os domingos do ciclo fica de fora. A regra está no site: os gatilhos do banco ainda não a conferem.

O descanso por sete dias ou dois domingos aparece em vermelho e informa o motivo. Uma folga em feriado entra no total de dias sem trabalho e soma zero ao DSR. Consulte a [tabela de metas e exemplos](DSR_5X2.md).

## Gerar escala

Na tela **Gerar escala** (gestor e administrador), o sistema monta o ciclo inteiro para os funcionários ativos escolhidos pelos filtros **Funcionário**, **Função**, **Setor** e **Gestor**. Cada filtro aceita 1 ou mais opções marcadas (sem marcação = todos; Função, Setor e Gestor têm "Sem …"), e os filtros se ajustam entre si como na Jornada. A escala segue o modelo de operação:

- **Seg–Sex:** folga no sábado e no domingo.
- **Seg–Sáb rotativa:** domingo de folga e a segunda folga espalhada pelo dia com menos gente de folga.
- **Seg–Dom contínua:** revezamento, com domingo de folga para mulheres após domingo trabalhado e para homens antes do 4º domingo seguido.

Antes de 16/12/2026 vale a regra antiga (6×1). O gerador respeita os ajustes manuais e os lançamentos já gravados nos dias fora do mês, e nunca publica uma escala com item em vermelho. A publicação grava todo o mês numa única transação (`salvar_escala_lote`), validada pelos mesmos gatilhos do lançamento manual.

### Modalidades: Escala automática e Padrão de grupo

A tela tem duas abas independentes. O **período** (ciclo, "Publicar a partir de" e "Feriado = folga geral") é comum; todo o resto é de cada modalidade: filtros (Funcionário, Função, Setor / equipe, Cidade e Gestor, com busca, marcar todos e limpar), parâmetros, botão **Gerar escala**, viabilidade, prévia e publicação. Gerar numa aba não usa nada da outra (`modalidades-escala.js`), e só os funcionários da modalidade entram na geração, na prévia e na publicação. O contador mostra "N elegíveis · M selecionados" e avisa quando um funcionário marcado ficou de fora por outro filtro. Não existe campo "Grupo" no cadastro: a equipe é o Setor.

- **Regra de DSR** (nas duas modalidades, logo abaixo dos filtros): **2 folgas por semana** (sem ACT/CCT; Portaria MTE 2.041/2026, art. 4º, § 1º) ou **Regime compensatório** (só com convenção ou acordo coletivo; art. 4º, §§ 3º e 4º).
  - *2 folgas por semana*: cada semana de segunda a domingo tem as suas 2 folgas, e cada pessoa fecha o ciclo com 1 folga para cada sábado e cada domingo do ciclo (4 sábados + 4 domingos = 8; 4 sábados + 5 domingos = 9). Na semana que cruza a virada do ciclo, as folgas ficam no ciclo em que caem o sábado e o domingo dela (ex.: as da semana de 11 a 17/01/2027 caem em 16 e 17/01). Com férias no ciclo, contam só os sábados e domingos depois da volta. O total é o alvo da geração; o calendário e o banco conferem as 2 de cada semana.
  - *Regime compensatório*: cada pessoa fecha o ciclo com dias do ciclo × 2 ÷ 7 DSR, **arredondado para cima** (31 dias → 9; 30 → 9; 28 → 8), em quaisquer dias. A semana pode ter menos de 2 (com aviso de 6 dias de trabalho), sem passar de 6 dias seguidos. Com férias no ciclo, conta só a partir da volta.
  - A escolha começa pela regra da empresa (`regime_dsr` da `config_escala`) e vale só para os funcionários daquela modalidade. Ao publicar, fica gravada para cada funcionário publicado naquele ciclo (migração 027): o banco e o calendário passam a conferir cada um pela sua regra. Sem a migração 027, só dá para publicar com a regra da configuração.
- **Escala automática:** distribui as folgas pelo padrão de cobertura e pelas preferências abaixo.
- **Padrão de grupo:** os funcionários seguem as linhas de um revezamento desenhado (Pessoa 1, Pessoa 2…), automaticamente (o 1º segue a Pessoa 1, o 2º a Pessoa 2; quem repete uma linha começa uma semana depois) ou escolhendo a linha de cada um. O desenho é o ponto de partida: a escala muda o mínimo de dias para cumprir todas as regras obrigatórias (DSR da semana ou do ciclo, conforme a regra de DSR, 1 DSR em domingo, máximo de 6 dias seguidos, mulher sem 2 domingos seguidos, férias, feriados e o mês anterior), e os dias mudados aparecem marcados na prévia.
- **Por pessoa × Por equipe** (Padrão de grupo, passo 2): *Por pessoa* é o revezamento por linhas (Pessoa 1, Pessoa 2...). *Por equipe*: você escolhe quantas equipes (2 a 10), marca os dias de trabalho de cada equipe e, no passo 3, escolhe quem é de cada equipe (automático: divididos na ordem). Todos da equipe seguem os mesmos dias, sem deslocamento entre eles. Quando uma regra obrigatória muda o dia de alguém (domingos da mulher, DSR do ciclo, 1 DSR em domingo), a escala muda a equipe inteira junto sempre que o mínimo e as regras deixam: folgar junto vale mais que seguir o desenho ao pé da letra. Férias e feriado de alguém não contam como equipe separada. No desenho, a linha "Pessoas trabalhando" soma os funcionários das equipes que trabalham em cada dia e fica em destaque abaixo do mínimo.
- **Mínimo de pessoas trabalhando por dia** (Padrão de grupo, passo 4; padrão 1 em cada dia): nenhum dia fica abaixo do mínimo. Vem logo depois das regras obrigatórias e antes do desenho: a escala muda o desenho onde for preciso, e os dias mudados aparecem marcados na prévia. 0 = sem mínimo nesse dia; feriado com "Feriado = folga geral" não tem mínimo. Quando a equipe não tem dias de trabalho suficientes para o mínimo (ex.: 6 pessoas com 9 DSR e mínimo 5 em todo dia), a viabilidade explica, e a escala fica o mais perto possível sem afrouxar regra. Entre as tentativas, vale sempre a ordem de prioridade: primeiro nenhuma regra quebrada, depois menos dias fora do mínimo (ou da cobertura, na Escala automática), e só então o menor custo.
- **Não deixar folgas no mesmo dia para quem segue a mesma linha** (opção do Padrão de grupo, passo 3): quando 2 ou mais funcionários seguem a mesma linha, cada um recebe a linha deslocada (primeiro em semanas inteiras, que mantêm o dia da semana; depois em dias) para que as folgas caiam em dias diferentes. A forma do desenho não muda. Ao ajustar as regras obrigatórias, a escala também evita juntar de novo as folgas dessas pessoas, mas sem passar por cima do desenho nem das regras. Quando a linha não tem dias para todos (ex.: 4 pessoas numa linha com Sáb+Dom de folga), a viabilidade avisa como preferência, e a prévia mostra quantos dias ficaram com 2 ou mais da mesma linha de folga.

### Padrão de cobertura, distribuição das folgas e viabilidade

- **Equipe:** vem dos filtros da modalidade. Marcar funcionário por funcionário é opcional; sem marcação entram todos os ativos dos filtros.
- **Padrão de cobertura** (seção 3): quantas pessoas trabalham em cada dia da semana. O campo "Dias úteis" preenche de segunda a sexta de uma vez, e cada dia pode ser ajustado. **Quantidade mínima** garante pelo menos o número pedido e põe o que sobra primeiro nos dias de maior pedido; **quantidade exata** busca exatamente o número; **quantidade máxima** nunca passa do número. Sem padrão, o gerador só segue as regras. Feriado com "Feriado = folga geral" e dia fora da operação não têm pedido. Os padrões podem ser salvos com nome **neste navegador**, como os do Padrão de grupo.
- **Distribuição das folgas** (seção 4): folgas em dias seguidos (preferir juntas, tanto faz ou não permitir), máximo de folgas seguidas (0 = sem limite), prioridade de folga no sábado, domingo ou nos dois, folgas espalhadas pelo ciclo, sábados e domingos de folga equilibrados entre os funcionários, dias da semana de folga alternados e **preservar folgas já gravadas** no período (DSR e feriado já lançados ficam como estão).
- **Ordem de prioridade:** regras obrigatórias (DSR da semana ou do ciclo, 1 DSR em domingo por ciclo, máximo de 6 dias seguidos, mulher sem 2 domingos seguidos, férias, feriados, metas que bloqueiam) > modalidade de cobertura > dias já lançados e ajustes manuais > menos gente além do mínimo > folgas equilibradas > demais preferências. A otimização olha o ciclo inteiro, com várias tentativas, e fica com a de menor custo. A otimização (`otimizador-escala.js`) só troca DSR e trabalho de uma mesma pessoa, dentro da semana (regime semanal) ou do ciclo (regime por ciclo): ninguém ganha nem perde DSR. Não mexe em ajustes manuais, férias, lançamentos mantidos, feriados nem dias antes de "Publicar a partir de".
- **Viabilidade e ajuste automático** (`cobertura.js`): confere se cada dia tem gente que pode trabalhar, se a equipe tem dias de trabalho suficientes depois do DSR, férias e feriados (no período e, no regime semanal, em cada semana), se sobra gente nos modos exato e máximo, os domingos (1 DSR em domingo por pessoa e mulher sem 2 domingos seguidos), os dias das semanas que cruzam o ciclo (regime semanal: cada pessoa só tem o que sobra do alvo depois das semanas inteiras), pedido em dia sem operação e folgas seguidas forçadas. Cada conflito é classificado como **regra obrigatória**, **configuração incoerente** ou **preferência**, com as regras em conflito, funcionários, dias, cobertura pedida, cobertura possível e o que ajustar. O que for impossível é **ajustado automaticamente**: a prévia já é a escala mais próxima do pedido, e o painel mostra, por dia da semana, o pedido e o que ficou. As regras obrigatórias nunca são afrouxadas.
- **Prévia:** por dia, quantos trabalham (com o pedido "≥3" ou "=3" e cor quando falta ou sobra) e quantos folgam; por pessoa, o total de DSR e os sábados e domingos de folga; resumo "Cobertura: X de Y dias atendidos" e preferências não atendidas na conferência. **Gerar outra opção** redistribui com as mesmas regras e configurações. Nada é gravado antes de **Confirmar e publicar**, e a confirmação lembra os dias fora do padrão.
- Afastamentos e indisponibilidades além das férias não existem no cadastro: para tirar alguém de um dia, use o ajuste manual na grade (clique na célula) ou deixe a folga já gravada e marque "Preservar folgas já gravadas".

Na grade do Gerar escala:

- **Bloqueado:** 7 dias seguidos de trabalho e mulher trabalhando 2 domingos seguidos (CLT, art. 386). O clique na célula que causaria isso é desfeito, com o motivo; o que vier de lançamentos já gravados aparece em vermelho e impede publicar.
- **Aviso de 6 dias seguidos:** 6 dias seguidos de trabalho, mesmo atravessando a semana (ex.: domingo a sexta), ficam marcados (canto laranja) e aparecem na conferência; os dias trabalhados antes do ciclo contam. Na troca de uma célula que deixe a pessoa assim, aparece um aviso acima da grade e no rodapé da tela. Não impede publicar.
- **Aviso:** semana (segunda a domingo) com 6 dias de trabalho fica marcada (canto laranja nos dias trabalhados) e aparece na conferência. Não impede publicar. A partir de 16/12/2026 essa semana já é erro (menos de 2 DSR ou acima de 42h), e o aviso não se repete; na 6×1, antes de 16/12/2026, fica só o aviso.

## Jornada de horário

Tela **Jornada** (migração 021). Regras em `js/jornada-horario.js`, repetidas no banco por `public.horario_jornada_erro`. Todos os cálculos usam minutos inteiros.

- **Campos informados:** jornada diária, duração do almoço, entrada e início do almoço. **Calculados:** término do almoço = início + duração; saída = entrada + jornada + duração. O almoço não conta como hora trabalhada.
- **Padrão:** 08:24 de jornada e 02:00 de almoço (entrada 08:00, almoço às 12:00), editáveis. Quem não tem jornada cadastrada usa o padrão.
- **Escala 5×2 (a partir de 16/12/2026):** 08:24 por dia = 42h semanais. Acima disso a jornada é salva com o aviso "Atenção! A jornada informada ultrapassa o limite diário padrão de 8h24min da nova escala 5x2. Verifique a conformidade da jornada."
- **Bloqueiam o salvamento:** campo vazio ou fora do formato HH:mm; jornada 00:00, negativa ou acima de 10:00 (CLT, art. 59); almoço negativo; almoço que começa na entrada ou antes dela, ou depois de cumprida a jornada; saída depois da meia-noite; intervalo menor que 1h em jornada acima de 6h ou menor que 15min acima de 4h (CLT, art. 71). Intervalo acima de 2h gera aviso (depende de acordo escrito ou convenção).
- **Vigência:** cada gravação vale a partir de uma data, hoje ou depois. Os dias anteriores continuam com a jornada da época, então o histórico das escalas e os totais de ciclos passados não mudam. Gravar de novo na mesma data substitui aquela vigência; vigências futuras podem ser canceladas.
- **Tabela do ciclo:** a coluna JORNADA mostra a jornada vigente no ciclo (HH:mm; "08:00 → 08:24" quando muda dentro do ciclo; o detalhe de horários aparece ao passar o mouse).
- **Extrações (.xlsx):** Escala do ciclo, Resumo de DSR e Funcionários trazem Jornada, Almoço, Entrada, Início almoço, Término almoço, Saída e Vigência da jornada, logo depois do Gestor. Nas duas do ciclo, valores que mudam dentro do ciclo saem como "08:00 → 08:24"; na lista de funcionários, a jornada vigente hoje.
- **Quem grava:** login geral (todos), administrador (próprio setor) e gestor (funcionários ligados a ele). Gerente e funcionário consultam e usam o formulário como simulação. Funcionário desativado não recebe jornada nova.
- **Filtros da lista:** nome (ou matrícula), função, setor (o centro de custo da planilha de ativos) e gestor, combináveis; função, setor e gestor têm a opção "Sem …". Os filtros se ajustam entre si: cada lista mostra só as opções que existem com os outros filtros escolhidos, com a quantidade de pessoas. "Selecionar todos os exibidos" respeita os filtros.

## Padrão de escala

Tela **Padrão** (migração 023). Regras em `js/padrao-escala.js`; o banco repete o limite de dias em `public.padroes_escala`.

- **Padrão:** dias da semana em que a pessoa trabalha, de segunda a domingo. De 1 a 5 dias: a escala 5×2 exige 2 DSR por semana.
- **Filtros da lista:** os mesmos da Jornada (nome ou matrícula, função, setor e gestor), ajustados entre si. Os filtros só mudam o que aparece; para aplicar a um grupo filtrado, use "Selecionar todos os exibidos".
- **Aplicar:** preenche os 3 ciclos seguintes ao atual (ex.: em 07/12/2026, de 16/12/2026 a 15/03/2027). Com funcionários selecionados, aplica só a eles; sem seleção, a todos com padrão no alcance do login.
- **Só dias vazios:** um dia que já tem lançamento (Trabalho, Folga ou Feriado) não muda. O padrão também não reescreve dias passados nem o ciclo atual.
- **Ajustes automáticos (sempre mais descanso):** dia de trabalho em feriado vira feriado não trabalhado; mulher não trabalha 2 domingos seguidos (CLT, art. 386); homem folga um domingo a cada 4, ou a cada 3 no comércio (Portaria MTE 2.041/2026, art. 5º); semana com menos de 2 DSR (feriado no dia de folga, ou a semana de transição de 16/12/2026) ganha folga no dia de trabalho mais próximo das folgas.
- **Conferência:** antes de publicar, a escala projetada passa pela mesma conferência do Gerar escala. Quem tem erro (por exemplo, por um lançamento já feito que deixa a semana sem DSR) fica de fora, com o motivo na tela; os demais são publicados. O banco confere de novo cada dia.
- **Quem grava e aplica:** login geral (todos), administrador (próprio setor) e gestor (funcionários ligados a ele). Funcionário desativado não recebe padrão.

## Dias fixos (página Escalas)

- **O que faz:** grava os dias de trabalho nos ciclos seguintes ao atual (de 1 a 12, à escolha; começa em 3) para os funcionários selecionados, **substituindo** os lançamentos existentes nesses dias (Trabalho, Folga ou Feriado). O ciclo atual e os dias passados não mudam.
- **Dois tipos:**
  - **Mesma semana sempre:** os mesmos dias da semana em todas as semanas (ex.: Seg–Sex).
  - **Ciclo inteiro (dia 16 ao dia 15):** uma grade com os dias do 1º ciclo gravado (o modelo), arrumados por semana de segunda a domingo, marcando Trabalho/Folga dia a dia. Só aparecem os dias do ciclo. Nos ciclos seguintes, cada dia repete o dia do modelo com o mesmo dia da semana, na mesma altura do ciclo (até 3 dias para cada lado). Assim domingo continua domingo, e o ciclo recomeça no dia 16. O botão **Copiar** traz o que já está lançado para um funcionário num ciclo escolhido (3 antes até 3 depois do atual), pelo mesmo dia equivalente: trabalho vira Trabalho; folga, feriado e dia sem lançamento viram Folga. A conferência olha os dias que serão gravados: mais de 6 dias seguidos, inclusive na virada de um ciclo para o outro, impede gravar; 6 seguidos é aviso; na regra semanal, cada semana de segunda a domingo tem no máximo 5 dias de trabalho.
- **Prioridade:** maior que a da tela Padrão. O Padrão só preenche dias vazios; os Dias fixos sobrescrevem. Aplicar o Padrão depois não desfaz os Dias fixos, porque esses dias já estão lançados.
- **Regras:** as mesmas do Padrão (1 a 5 dias; feriado vira feriado não trabalhado; domingos de mulheres e homens; 2 DSR por semana) e a mesma conferência do Gerar escala. Os lançamentos do ciclo atual entram na conferência das semanas de borda; quem ficar com erro fica de fora, com o motivo.
- **Confirmação:** antes de gravar, mostra quantos dias serão substituídos, preenchidos e já iguais.
- **Padrão:** a opção "Salvar também como padrão" (marcada por padrão) grava os mesmos dias na tela Padrão, para os ciclos seguintes. Só no tipo "Mesma semana sempre": a tela Padrão guarda uma semana só.
- **Quem usa:** login geral (todos), administrador (próprio setor) e gestor (funcionários ligados a ele). O banco confere cada funcionário.

## Limpar escala (página Escalas)

- **O que faz:** apaga os lançamentos (Trabalho, Folga e Feriado) dos funcionários selecionados num período; os dias ficam sem marcação.
- **Período:** de hoje em diante, até 366 dias (padrão: de hoje até o fim dos 3 ciclos seguintes). Dias passados não são apagados, para preservar o histórico.
- **Confirmação:** mostra quantos lançamentos de quantos funcionários serão apagados. A remoção é auditada no banco.
- **Quem usa:** os mesmos perfis que lançam escala (geral, administrador do próprio setor e gestor dos seus funcionários). Funcionário desativado não aparece na lista.

## Quem pode alterar

Desde a migração 014, cada login tem um único setor ([Logins, setores e funcionários](LOGINS_E_GRUPOS.md)). O administrador cadastra funcionários, importa a planilha e publica escalas **do próprio setor**. O gestor altera e publica a escala do próprio setor. O login geral consulta todos os setores, cadastra e importa funcionários em qualquer setor e, desde a migração 022, altera escalas como o administrador em qualquer setor: lança, publica e corrige o histórico de funcionário desativado. O perfil de consulta visualiza seu setor. O banco confere as permissões, valida a versão do registro e audita as alterações. Desativar um funcionário preserva seu histórico.

## Mensagens de bloqueio

- "a semana de … precisa de 2 DSR (Portaria MTE 2.041/2026, art. 4º, § 1º)": regra legal sem ACT/CCT (migração 017).
- "meta da empresa (política interna, não exigida pela Portaria)": meta 1+1+5 de dezembro com `meta_dez_2026 = obrigatoria`.
- "o regime compensatório (ACT/CCT) exige …": meta mensal no regime compensatório.
- "a escala 5x2 exige dois DSR por semana": mensagem das migrações antigas 007 e 009. Não as reexecute; aplique até a [017](../sql/017_dsr_semanal_regime.sql). [Configuração do Supabase](CONFIGURACAO_SUPABASE.md)
