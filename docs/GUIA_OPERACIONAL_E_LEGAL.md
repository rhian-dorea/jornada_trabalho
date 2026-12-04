# Leitura das leis de descanso e escala 5×2

Fontes oficiais conferidas em **04/12/2026**. Este guia trata do planejamento por data. O regime usado pelo aplicativo fica em `public.config_escala` (migração 017) e deve refletir a situação real da empresa.

## As duas folgas precisam cair na mesma semana?

**Sem acordo ou convenção coletiva, sim.** A partir de 16/12/2026 a regra geral é:

> "São assegurados a todo empregado dois dias de repouso semanal, cada um de vinte e quatro horas consecutivas, um dos quais preferencialmente aos domingos." — Portaria MTE 2.041/2026, art. 4º, *caput*
>
> "Os dois dias de repouso serão concedidos em cada semana de trabalho, ressalvado o regime compensatório previsto no § 2º do art. 7º da Constituição Federal." — art. 4º, § 1º

A exceção depende de instrumento coletivo:

> "Convenção ou acordo coletivo de trabalho poderá excepcionalmente estabelecer regime compensatório que assegure, na média, a fruição de dois dias de repouso semanal no mês-calendário, garantido o gozo de ao menos um dos repousos no período no máximo, seis dias consecutivos de trabalho." — art. 4º, § 3º

[EC 141/2026, art. 7º, XV e § 2º; arts. 6º e 10](https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc141.htm) · [Portaria MTE 2.041/2026][portaria]

**Como o aplicativo aplica.** Com `regime_dsr = semanal` (padrão), cada semana de segunda a domingo a partir de 16/12/2026 precisa de 2 DSR. Na semana de 14 a 20/12/2026 contam só os dias a partir de 16/12. O banco recusa o lançamento que deixaria a semana com menos de 2 dias livres para DSR. Com `regime_dsr = compensatorio`, que só deve ser ligado se houver ACT ou CCT aplicável, vale a meta mensal descrita abaixo, e a semana deixa de ser conferida isoladamente. O sétimo dia seguido continua bloqueado nos dois regimes.

A Portaria define semana de segunda a domingo "para fins de pagamento de remuneração" (art. 12, § 4º). Usar o mesmo recorte para contar os repousos é a leitura conservadora adotada pelo aplicativo.

**Exemplo do erro que a regra semanal evita.** Cinco folgas de 16 a 20/12 e trabalho de 21 a 31/12 (o Natal interrompe a sequência) somam 5 DSR no período e nunca chegam a 7 dias seguidos. Mesmo assim, a semana de 21 a 27/12 fica com zero DSR, porque feriado não é DSR. A meta mensal sozinha aceitava essa escala.

## Como se calcula a média mensal?

> "Para fins do disposto no § 3º, considera-se assegurada a média de dois dias de repouso semanal quando o número de repousos concedidos no mês-calendário for igual ou superior ao dobro do número de dias do mês divido por sete, arredondado para o número inteiro imediatamente superior." — art. 4º, § 4º

A fórmula só vale no regime compensatório do § 3º. Em um mês de 28 dias o resultado é 8; em meses de 29, 30 ou 31 dias, 9.

**Dezembro/2026.** A Portaria não tem regra proporcional para meio mês. A meta de 1 + 1 + 5 DSR (01–07, 08–14 e 16–31) é **política interna da empresa**: 16 × 2 ÷ 7 = 4,57, arredondado para 5. No aplicativo ela é configurável em `meta_dez_2026`:

| Valor | Efeito |
| --- | --- |
| `aviso` (padrão) | Mostra "meta da empresa", sem bloquear. A escala seg–sex com 4 DSR em 16–31/12 (19, 20, 26 e 27), mais o Natal, cumpre a lei |
| `obrigatoria` | Bloqueia como meta da empresa, **além** da regra semanal. O gerador acrescenta uma folga entre 28 e 31/12 |
| `off` | Só a regra semanal |

As folgas de 2 e 3/1/2027 pertencem à semana de 28/12 a 3/1. Por isso o seg–sex tem 4, e não 5, DSR entre 16 e 31/12. [Cálculo por período](DSR_5X2.md)

## O sexto dia gera pagamento em dobro?

Para apurar a remuneração, é preciso identificar se a data era destinada ao repouso. Nos serviços em que esse trabalho é permitido, a portaria prevê pagamento em dobro pelo repouso trabalhado, salvo concessão de folga compensatória na mesma semana. Saber apenas que era o sexto dia da sequência é insuficiente para calcular a verba. A escala registra datas. A apuração de horas extras e de valores cabe à folha. [Portaria MTE, art. 5º, §§ 6º e 7º][portaria]

## Com que frequência a folga cai no domingo?

Para as mulheres que trabalham aos domingos, a CLT prevê revezamento quinzenal (Portaria, art. 5º, § 3º). Para os demais, o repouso "deverá coincidir, preferencialmente, pelo menos uma vez no período máximo de quatro semanas, com o domingo" (art. 5º, § 5º). No comércio em geral, a coincidência é obrigatória ao menos uma vez a cada três semanas (art. 5º, § 4º; Lei 10.101/2000). O aplicativo bloqueia dois domingos seguidos para mulheres. Para homens, a partir de 16/12/2026, avisa no 4º domingo seguido trabalhado, ou no 3º se `comercio = true`, sem bloquear, porque o § 5º usa "preferencialmente". O gerador já folga o domingo antes de chegar a esse limite. [CLT, art. 386](https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm) · [Lei 10.101/2000, art. 6º](https://planalto.gov.br/ccivil_03/leis/l10101compilado.htm)

## Como tratar um feriado?

Nas atividades abrangidas pelo art. 9º da Lei 605/1949, trabalhar no feriado dá direito à remuneração em dobro, salvo concessão de outra folga. No comércio, o art. 6º-A também exige autorização em convenção coletiva e observância da legislação municipal. [Lei 605/1949, art. 9º](https://www.planalto.gov.br/ccivil_03/leis/l0605.htm) · [Lei 10.101/2000, art. 6º-A](https://planalto.gov.br/ccivil_03/leis/l10101compilado.htm)

No aplicativo, o calendário considera os feriados nacionais e os cadastrados pela empresa em `config_escala.feriados`. Um feriado sem município (estadual, como 2/7 na Bahia) vale para todos; um feriado com município vale só para quem trabalha nele, conforme a coluna `municipio` do cadastro (importada da planilha de ativos). A política de contagem atribui zero DSR ao feriado mesmo que coincida com folga ou descanso obrigatório. Uma pessoa com nove DSR e um feriado não trabalhado em outra data tem dez dias sem trabalho e nove DSR. [Regras de contagem](DSR_5X2.md)

[portaria]: https://www.gov.br/trabalho-e-emprego/pt-br/assuntos/legislacao/portarias-1/portarias-vigentes-3/copy2_of_Portaria_MTE_2041_2026_retificada.pdf/@@download/file
