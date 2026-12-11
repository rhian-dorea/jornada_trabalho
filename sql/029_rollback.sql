-- Reverte a 029: a regra de acesso de jornadas volta a ser a da 018 (permissão conferida em cada lançamento).
-- Não altera dados.
begin;

drop policy jornadas_escopo on public.jornadas;
create policy jornadas_escopo on public.jornadas for select to authenticated
  using (exists(select 1 from public.funcionarios f where f.id = funcionario_id
    and public.pode_ver_funcionario(f.equipe, f.gestor_id)));

drop function public.funcionarios_visiveis();

commit;
