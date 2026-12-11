# Como calcular o DSR de cada funcionário

No resumo abaixo do calendário, **DSR** conta as datas de descanso e **Faltam** indica quantos descansos ainda precisam ser concedidos. A contagem é individual. A regra depende do regime configurado em `public.config_escala` (migração 017).

## Sem acordo ou convenção coletiva (`regime_dsr = semanal`, padrão)

| Período | Exigência | Fonte |
| --- | --- | --- |
| Até 15/12/2026 | 4 DSR por mês (meta histórica da empresa) e no máximo 6 dias seguidos | Política interna |
| Semana de 14 a 20/12/2026 | 2 DSR entre 16 e 20/12 | Portaria MTE 2.041/2026, art. 4º, § 1º |
| Toda semana de segunda a domingo a partir de 21/12/2026 | 2 DSR na semana | Portaria MTE 2.041/2026, art. 4º, § 1º |
| Dezembro/2026 | Meta da empresa: 1 (01–07) + 1 (08–14) + 5 (16–31). Por padrão só avisa | Política interna; a Portaria não tem regra proporcional |

**Exemplo seg–sex em dezembro/2026.** As folgas de sábado e domingo caem em 19, 20, 26 e 27/12, e o Natal é feriado. Cada semana tem 2 DSR, então a escala é legal. De 16 a 31/12 há 4 DSR, porque as folgas de 2 e 3/1 pertencem à semana de 28/12 a 3/1. Com a meta em `aviso`, o resumo mostra "Meta da empresa: faltam 1", sem bloquear. Com `obrigatoria`, o lançamento é bloqueado com a mensagem "meta da empresa (política interna, não exigida pela Portaria)".

**Exemplo bloqueado.** Folgas de 16 a 20/12 e trabalho de 21 a 24/12: ao lançar Trabalho em 26/12, o sistema recusa, porque a semana de 21 a 27/12 ficaria com um único dia livre e o Natal não conta como DSR.

## Ciclo da escala: o mês do calendário

A escala é planejada por mês, do dia 1º ao último dia do mês (migração 028; `dia_inicio_ciclo = 1` em `config_escala`). Antes era do dia 16 ao dia 15 do mês seguinte. O site usa sempre o mês, mesmo antes da 028; a migração ajusta o banco (regime compensatório e regra gravada por mês). **Dezembro/2026 é o mês da transição:** de 1 a 15/12 vale a regra antiga (6×1) e as regras do ciclo contam de 16 a 31/12. O primeiro mês inteiro na nova regra é **janeiro/2027**.

```
Dezembro/2026:  01–15 regra antiga · 14–20/12 (conta 16–20) · 21–27/12 · 28/12–03/01
                                                         28–31/12 em dezembro · 01–03/01 em janeiro
```

- A regra legal continua semanal. Uma semana dividida entre dois meses é conferida inteira: ao gerar o mês seguinte, o que já foi publicado de 28 a 31/12 é mantido e as folgas que faltam caem em janeiro.
- **Regra de DSR escolhida em Gerar escala** (Escala automática e Padrão de grupo; gravada por funcionário e ciclo pela migração 027; desde a 028, por mês):
  - **2 folgas por semana** (sem ACT/CCT): 2 DSR em cada semana de segunda a domingo, e o gerador fecha cada pessoa com **1 folga para cada sábado e cada domingo do mês**: dezembro/2026, de 16 a 31, 2 + 2 = **4**; janeiro/2027, 5 + 5 = **10**; fevereiro/2027, 4 + 4 = **8**; agosto/2027, 4 sábados + 5 domingos = **9**. Com férias no mês, contam só os sábados e domingos depois da volta.
    - Cada fim de semana fica num mês só, e as 2 folgas da semana que cruza a virada do mês ficam no mês em que caem o sábado e o domingo dela. Ex.: a semana de 28/12/2026 a 03/01/2027 tem o fim de semana em 02 e 03/01 (janeiro). Então dezembro não tem folga de 28 a 31/12, e as 2 folgas dessa semana caem em **02 e 03/01 para todos** (01/01 é feriado). Em operação de segunda a domingo, ninguém trabalha nesse fim de semana; em Seg–Sáb, ninguém trabalha no sábado 02/01.
    - Esse total é o alvo do Gerar escala (aviso na conferência para quem ficar fora dele por ajuste manual), não um mínimo legal: o calendário e o banco conferem as 2 folgas de cada semana.
  - **Regime compensatório** (só com convenção ou acordo coletivo): cada pessoa fecha o ciclo com ⌈dias do ciclo × 2 ÷ 7⌉ DSR, arredondado para cima (31 dias → **9**; 30 → **9**; 28 → **8**), em quaisquer dias do ciclo. A semana pode ter menos de 2; sete dias seguidos continuam proibidos. A Portaria (art. 4º, § 4º) fala em mês-calendário, que agora é o próprio ciclo. Em dezembro/2026 a conta vale de 16 a 31/12: 16 dias × 2 ÷ 7 = 4,57 → **5**.
  - A antiga configuração `dsr_ciclo` (alvo de 9 também no regime semanal) deixou de existir: a fórmula só vale no regime compensatório.
- A meta da empresa de dezembro (5 DSR de 16 a 31/12) cabe inteira no mês de dezembro e continua como aviso (ou obrigatória, se configurada). Na regra de 2 folgas por semana, o alvo de dezembro é 4 (a aba "Só a lei"); a aba "Meta da empresa" fecha com 5.

## Regime compensatório pelo ciclo (`regime_dsr = ciclo` ou regra gravada em Gerar escala; migrações 024 e 027)

| Ciclo | Mínimo |
| --- | ---: |
| Dezembro/2026 (de 16 a 31: 16 dias) | 5 |
| 31 dias (ex.: janeiro/2027) | 9 |
| 30 dias | 9 |
| 28 ou 29 dias (fevereiro) | 8 |

Sem mínimo por semana: os DSR podem cair em qualquer dia do mês, e a semana pode ter seis dias de trabalho. Sete dias seguidos continuam bloqueados, mulheres não trabalham dois domingos seguidos e feriado não conta como DSR. O gerador fecha cada pessoa com o mínimo do ciclo; a conferência mostra erro para quem ficar abaixo.

## Com ACT/CCT (`regime_dsr = compensatorio`)

| Período | Mínimo | Como conferir |
| --- | ---: | --- |
| Até novembro/2026 | 4 por mês | Meta histórica da empresa |
| Dezembro/2026 | 1 + 1 + 0 + 5 | 01–07, 08–14, 15 e 16–31 |
| Janeiro/2027 em diante | 8 ou 9 | Dias do mês × 2 ÷ 7, arredondado para cima (art. 4º, § 4º): 8 em fevereiro de 28 dias, 9 nos demais |

Neste regime a semana pode ter um ou três DSR, desde que a meta do mês seja cumprida e ninguém trabalhe sete dias seguidos. A meta é do **mês-calendário** (art. 4º, § 4º), que é o próprio ciclo da escala; com o ciclo de 16 a 15 (`dia_inicio_ciclo = 16`), só as metas de meses que cabem inteiros no ciclo são cobradas na tela. O banco confere cada mês ao gravar.

## Quais datas entram

- Uma folga lançada, ou um descanso calculado (sequência de trabalho, domingos ou os dois últimos dias livres da semana), vale um DSR em dia comum. Dois motivos na mesma data valem um único DSR.
- Feriados nacionais, estaduais e os municipais **do município da pessoa** entram com zero DSR, inclusive quando a pessoa folga ou o sistema identifica descanso obrigatório. O motivo do descanso continua visível.
- Uma data vazia sem descanso calculado fica disponível para planejamento.
- Ao gravar Trabalho, o sistema verifica se ainda restam datas livres suficientes na semana (e no período, quando a meta bloqueia).

Para as fontes e o texto literal da Portaria, consulte a [leitura das leis](GUIA_OPERACIONAL_E_LEGAL.md).
