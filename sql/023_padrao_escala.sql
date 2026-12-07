-- Aplicar uma vez no SQL Editor, após a 022.
-- Padrão de escala por funcionário: em quais dias da semana ele trabalha (segunda a domingo).
-- A tela "Padrão" usa esse padrão para preencher os 3 ciclos seguintes ao atual, somente nos
-- dias ainda sem lançamento, pela publicação em lote já existente (salvar_escala_lote).
-- Quem grava: os mesmos que lançam escala (pode_gerir_funcionario): geral (todos),
-- administrador (próprio setor) e gestor (funcionários ligados a ele).
begin;

-- dias: 7 caracteres '0'/'1', índice 0 = segunda ... 6 = domingo (ex.: '1111100' = Seg–Sex).
-- Na escala 5×2 cada semana tem 2 DSR: no máximo 5 dias de trabalho.
create table public.padroes_escala (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null unique references public.funcionarios(id) on delete cascade,
  dias text not null,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  constraint padrao_escala_dias check (dias ~ '^[01]{7}$' and length(replace(dias, '0', '')) between 1 and 5)
);

create trigger auditar_padroes_escala after insert or update or delete on public.padroes_escala
for each row execute function public.auditar_alteracao();

alter table public.padroes_escala enable row level security;
revoke all on public.padroes_escala from public, anon, authenticated;
grant select on public.padroes_escala to authenticated;
create policy padroes_escala_ler on public.padroes_escala for select to authenticated
  using (exists(select 1 from public.funcionarios f where f.id = funcionario_id
    and public.pode_ver_funcionario(f.equipe, f.gestor_id)));

-- Grava (ou, com p_dias nulo, remove) o padrão de um ou vários funcionários. Retorna quantos mudaram.
create or replace function public.salvar_padrao_escala(p_funcionarios uuid[], p_dias text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_perfil text := public.meu_perfil(); v_ids uuid[]; v_id uuid; v_func record; v_total integer := 0;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '42501'; end if;
  if v_perfil is null or v_perfil not in ('geral', 'administrador', 'gestor') then
    raise exception 'Sem permissão para alterar o padrão de escala' using errcode = '42501';
  end if;
  select array_agg(distinct x) into v_ids from unnest(p_funcionarios) x where x is not null;
  if v_ids is null or cardinality(v_ids) > 5000 then
    raise exception 'Informe de 1 a 5000 funcionários' using errcode = '22023';
  end if;
  if p_dias is not null and (p_dias !~ '^[01]{7}$' or length(replace(p_dias, '0', '')) not between 1 and 5) then
    raise exception 'Padrão inválido: marque de 1 a 5 dias de trabalho na semana (escala 5×2)' using errcode = '23514';
  end if;
  foreach v_id in array v_ids loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_id::text, 0));
    select equipe, gestor_id, ativo into v_func from public.funcionarios where id = v_id;
    if not found then raise exception 'Funcionário inexistente' using errcode = '23503'; end if;
    if not public.pode_gerir_funcionario(v_func.equipe, v_func.gestor_id) then
      raise exception 'Sem permissão para este funcionário' using errcode = '42501';
    end if;
    if p_dias is null then
      delete from public.padroes_escala where funcionario_id = v_id;
      if found then v_total := v_total + 1; end if;
      continue;
    end if;
    if not v_func.ativo then
      raise exception 'Funcionário desativado não recebe padrão de escala' using errcode = '42501';
    end if;
    insert into public.padroes_escala as p (funcionario_id, dias) values (v_id, p_dias)
      on conflict (funcionario_id) do update
        set dias = excluded.dias, atualizado_em = now(), atualizado_por = auth.uid()
        where p.dias is distinct from excluded.dias;
    if found then v_total := v_total + 1; end if;
  end loop;
  return v_total;
end $$;

revoke execute on function public.salvar_padrao_escala(uuid[], text) from public, anon;
grant execute on function public.salvar_padrao_escala(uuid[], text) to authenticated;

commit;
