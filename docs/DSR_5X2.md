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

## Ciclo de 16 a 15

A escala é planejada por ciclo, do dia 16 ao dia 15 do mês seguinte (configurável em `dia_inicio_ciclo`). O primeiro ciclo da nova regra é **16/12/2026 a 15/01/2027**.

```
Semanas do ciclo 1:  14–20/12 (conta 16–20) · 21–27/12 · 28/12–03/01 · 04–10/01 · 11–17/01
                                                                    11–15 no ciclo 1 · 16–17 no ciclo 2
```

- A regra legal continua semanal. Uma semana dividida entre dois ciclos é conferida inteira: ao gerar o ciclo seguinte, o que já foi publicado de 11 a 15/01 é mantido e as folgas que faltam caem em 16 e 17/01.
- **DSR exato no ciclo (padrão, `dsr_ciclo: exato`):** o gerador fecha cada pessoa com ⌈dias do ciclo × 2 ÷ 7⌉ DSR (31 dias → **9**; 28 dias → **8**). Sem acordo coletivo, essa fórmula não é exigência da Portaria (ela vale para mês-calendário no regime compensatório): é política da empresa.
  - Quem ficaria com **10** tem a folga da semana que atravessa o fim do ciclo (ex.: 14/01) levada para o lado de fora (16 ou 17/01). A semana 11–17/01 continua com 2 DSR, e essa folga conta no ciclo seguinte. Nenhum DSR é perdido.
  - Quem ficaria com **8** (ex.: seg–sex, com 19, 20, 26, 27/12 e 2, 3, 9, 10/01) ganha uma folga a mais no dia com menos gente de folga.
  - Se ajustes manuais impedirem o alvo, a conferência mostra um aviso para a pessoa. Com `dsr_ciclo: livre`, vale só a regra semanal e o total varia de 8 a 10.
- A meta da empresa de dezembro (5 DSR de 16 a 31/12) cabe inteira no ciclo 1 e continua como aviso (ou obrigatória, se configurada).

## Por ciclo (`regime_dsr = ciclo`, migração 024)

| Ciclo | Mínimo |
| --- | ---: |
| 31 dias (ex.: 16/01 a 15/02/2027) | 9 |
| 30 dias | 9 |
| 28 ou 29 dias (16/02 a 15/03) | 8 |

Sem mínimo por semana: os DSR podem cair em qualquer dia do ciclo de 16 a 15, e a semana pode ter seis dias de trabalho. Sete dias seguidos continuam bloqueados, mulheres não trabalham dois domingos seguidos e feriado não conta como DSR. O gerador fecha cada pessoa com o mínimo do ciclo; a conferência mostra erro para quem ficar abaixo.

## Com ACT/CCT (`regime_dsr = compensatorio`)

| Período | Mínimo | Como conferir |
| --- | ---: | --- |
| Até novembro/2026 | 4 por mês | Meta histórica da empresa |
| Dezembro/2026 | 1 + 1 + 0 + 5 | 01–07, 08–14, 15 e 16–31 |
| Janeiro/2027 em diante | 8 ou 9 | Dias do mês × 2 ÷ 7, arredondado para cima (art. 4º, § 4º): 8 em fevereiro de 28 dias, 9 nos demais |

Neste regime a semana pode ter um ou três DSR, desde que a meta do mês seja cumprida e ninguém trabalhe sete dias seguidos. A meta é do **mês-calendário** (art. 4º, § 4º): num ciclo de 16 a 15, só as metas de meses que cabem inteiros no ciclo são cobradas na tela; o banco confere cada mês ao gravar.

## Quais datas entram

- Uma folga lançada, ou um descanso calculado (sequência de trabalho, domingos ou os dois últimos dias livres da semana), vale um DSR em dia comum. Dois motivos na mesma data valem um único DSR.
- Feriados nacionais, estaduais e os municipais **do município da pessoa** entram com zero DSR, inclusive quando a pessoa folga ou o sistema identifica descanso obrigatório. O motivo do descanso continua visível.
- Uma data vazia sem descanso calculado fica disponível para planejamento.
- Ao gravar Trabalho, o sistema verifica se ainda restam datas livres suficientes na semana (e no período, quando a meta bloqueia).

Para as fontes e o texto literal da Portaria, consulte a [leitura das leis](GUIA_OPERACIONAL_E_LEGAL.md).
