-- Semanas (segunda a domingo) a partir de 16/12/2026 com menos de 2 dias livres para DSR.
-- Rode no SQL Editor depois de aplicar a 017. Lista só funcionários ativos com lançamentos na semana.
with semanas as (
  select f.id, f.nome, f.equipe, s::date as inicio
  from public.funcionarios f
  cross join pg_catalog.generate_series(date '2026-12-14',
    (select coalesce(max(data), date '2026-12-14') from public.jornadas), interval '7 day') s
  where f.ativo
), dias as (
  select s.id, s.nome, s.equipe, s.inicio, d::date as dia
  from semanas s
  cross join lateral pg_catalog.generate_series(greatest(s.inicio, date '2026-12-16'), s.inicio + 6, interval '1 day') d
)
select nome, equipe, to_char(inicio, 'DD/MM/YY') as semana_de, to_char(inicio + 6, 'DD/MM/YY') as ate,
  count(*) filter (where not public.eh_feriado_funcionario(dias.id, dia) and not exists (
    select 1 from public.jornadas j where j.funcionario_id = dias.id and j.data = dias.dia
      and j.situacao in ('trabalho', 'feriado'))) as dias_livres_para_dsr
from dias
where exists (select 1 from public.jornadas j where j.funcionario_id = dias.id and j.data between dias.inicio and dias.inicio + 6)
group by nome, equipe, inicio
having count(*) filter (where not public.eh_feriado_funcionario(dias.id, dia) and not exists (
    select 1 from public.jornadas j where j.funcionario_id = dias.id and j.data = dias.dia
      and j.situacao in ('trabalho', 'feriado'))) < 2
order by inicio, equipe, nome;
