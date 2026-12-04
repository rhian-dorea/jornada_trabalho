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

## Com ACT/CCT (`regime_dsr = compensatorio`)

| Período | Mínimo | Como conferir |
| --- | ---: | --- |
| Até novembro/2026 | 4 por mês | Meta histórica da empresa |
| Dezembro/2026 | 1 + 1 + 0 + 5 | 01–07, 08–14, 15 e 16–31 |
| Janeiro/2027 em diante | 8 ou 9 | Dias do mês × 2 ÷ 7, arredondado para cima (art. 4º, § 4º): 8 em fevereiro de 28 dias, 9 nos demais |

Neste regime a semana pode ter um ou três DSR, desde que a meta do mês seja cumprida e ninguém trabalhe sete dias seguidos.

## Quais datas entram

- Uma folga lançada, ou um descanso calculado (sequência de trabalho, domingos ou os dois últimos dias livres da semana), vale um DSR em dia comum. Dois motivos na mesma data valem um único DSR.
- Feriados nacionais e os cadastrados pela empresa entram com zero DSR, inclusive quando a pessoa folga ou o sistema identifica descanso obrigatório. O motivo do descanso continua visível.
- Uma data vazia sem descanso calculado fica disponível para planejamento.
- Ao gravar Trabalho, o sistema verifica se ainda restam datas livres suficientes na semana (e no período, quando a meta bloqueia).

Para as fontes e o texto literal da Portaria, consulte a [leitura das leis](GUIA_OPERACIONAL_E_LEGAL.md).
