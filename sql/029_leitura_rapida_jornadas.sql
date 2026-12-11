-- Aplicar uma vez no SQL Editor, depois da 025 (com ou sem a 026, 027 e 028).
-- 029: leitura mais rápida dos lançamentos (tabela jornadas) para quem está logado no site.
-- Antes (018), a regra de acesso de jornadas conferia a permissão em cada lançamento: para cada linha o banco
-- procurava o funcionário e chamava pode_ver_funcionario (que consulta o perfil, o setor e o gestor). Com muitos
-- funcionários e semanas de escala, a leitura da página de escalas passava do tempo máximo do Supabase
-- ("canceling statement due to statement timeout").
-- Agora a lista de funcionários visíveis é montada uma vez por consulta (funcionarios_visiveis), e cada lançamento
-- só confere se o funcionário está nessa lista. Quem vê o quê não muda: é a mesma regra (pode_ver_funcionario) de antes.
-- Não altera dados nem as rotinas de gravação. Para desfazer: sql/029_rollback.sql.
begin;

do $$begin
  if to_regprocedure('public.acessa_gestor(uuid)') is null then
    raise exception 'Aplique a 025 antes da 029';
  end if;
end $$;

-- Funcionários que o login atual pode ver: a mesma regra da tabela funcionarios (pode_ver_funcionario), que só
-- depende do setor e do gestor. Por isso ela é conferida uma vez para cada par (setor, gestor) existente, e não
-- para cada funcionário.
create or replace function public.funcionarios_visiveis() returns setof uuid
language sql stable security definer set search_path='' as $$
  with permitidos as materialized (
    select k.equipe, k.gestor_id
    -- offset 0: o banco agrupa os pares antes de conferir (sem isso, ele conferia funcionário por funcionário).
    from (select distinct f.equipe, f.gestor_id from public.funcionarios f offset 0) k
    where public.pode_ver_funcionario(k.equipe, k.gestor_id)
  )
  select f.id from public.funcionarios f
  join permitidos p on p.equipe is not distinct from f.equipe and p.gestor_id is not distinct from f.gestor_id
$$;
revoke execute on function public.funcionarios_visiveis() from public, anon;
grant execute on function public.funcionarios_visiveis() to authenticated;

drop policy jornadas_escopo on public.jornadas;
create policy jornadas_escopo on public.jornadas for select to authenticated
  using (funcionario_id in (select public.funcionarios_visiveis()));

commit;
