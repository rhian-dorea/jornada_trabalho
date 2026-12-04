# Regras de lançamento na escala

## Quando Trabalho é permitido

Todos os cargos podem ter **seis dias de trabalho na mesma semana**, inclusive seis seguidos. Ao inserir Trabalho entre lançamentos já existentes, o sistema conta as datas consecutivas dos dois lados. Folga, descanso ou uma interrupção nos lançamentos quebra a sequência. A contagem atravessa meses e anos.

| Escala existente | Tentativa | Resultado da regra de sequência |
| --- | --- | --- |
| Trabalho de 13 a 17/12/26 e descanso em 19/12 | Trabalho em 18/12 | Permitido. A sequência termina no sexto dia |
| Trabalho de 13 a 17/12/26 e também em 19/12 | Trabalho em 18/12 | Bloqueado. O lançamento uniria sete dias seguidos |
| Trabalho de segunda a quarta e de sexta a sábado, com folga na quinta | Trabalho no domingo | A semana chega a seis dias trabalhados. A maior sequência é de três dias |

O calendário usa os trabalhos anteriores para indicar o descanso obrigatório. Ao salvar, também verifica o futuro e a disponibilidade de datas para cumprir a meta individual. O exemplo do domingo ainda depende do revezamento dominical.

## Domingos, DSR e feriados

Para funcionárias cadastradas como mulheres, o sistema impede trabalho em dois domingos consecutivos, inclusive na virada do mês. Uma folga em dia útil interrompe a sequência diária e preserva a contagem dos domingos. Para homens, o aplicativo não impõe esse bloqueio dominical específico.

O descanso por sete dias ou dois domingos aparece em vermelho e informa o motivo. Corrigir ou remover um lançamento recalcula as datas afetadas. Uma folga em feriado nacional entra no total de dias sem trabalho e soma zero ao DSR. Consulte a [tabela de metas e exemplos de contagem](DSR_5X2.md).

## Quem pode alterar

O administrador gerencia funcionários e jornadas. O gestor altera a escala das equipes autorizadas. O perfil de consulta visualiza sua equipe. O banco confere as permissões, valida a versão do registro e audita as alterações. Desativar um funcionário preserva seu histórico.

## Quando aparece “a escala 5x2 exige dois DSR por semana”

Essa mensagem pertence às migrações antigas 007 e 009. Em um banco atualizado até 011, execute a [migração 012](../sql/012_dsr_compensacao_mensal.sql) e depois a [013](../sql/013_dsr_proporcional.sql). A primeira retira a trava de cinco dias na semana e a segunda instala a meta de DSR por período. O banco valida os lançamentos inclusive quando a tela roda localmente. [Configuração do Supabase](CONFIGURACAO_SUPABASE.md)
