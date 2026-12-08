-- Aplicar uma vez no SQL Editor, após a 025.
-- Férias: período em que o funcionário não pode ter Trabalho nem DSR lançados.
--  * inicio  = primeiro dia de férias; retorno = dia da volta ao trabalho (já não é férias).
--    Dias de férias: de inicio até retorno - 1. Padrão de 30 dias (sugerido na tela) e mínimo de 20.
--  * Ao gravar, os lançamentos (trabalho/DSR) que já existirem nesses dias são apagados.
--  * Um gatilho em public.jornadas recusa Trabalho ou DSR em dia de férias (site, lote e importação).
--  * Na escala do site e no Excel o dia de férias aparece como F (o DSR passou a ser D).
-- Quem grava: os mesmos que lançam escala (pode_gerir_funcionario): geral (todos),
-- administrador (próprio setor) e gestor (funcionários ligados a ele). Quem vê o funcionário vê as férias.
begin;

create table public.ferias (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.funcionarios(id) on delete cascade,
  inicio date not null,
  retorno date not null,
  criado_em timestamptz not null default now(),
  criado_por uuid default auth.uid(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid default auth.uid(),
  constraint ferias_dias check (retorno - inicio >= 20)
);
create index ferias_funcionario_periodo on public.ferias (funcionario_id, inicio, retorno);

create trigger auditar_ferias after insert or update or delete on public.ferias
for each row execute function public.auditar_alteracao();

alter table public.ferias enable row level security;
revoke all on public.ferias from public, anon, authenticated;
grant select on public.ferias to authenticated;
create policy ferias_ler on public.ferias for select to authenticated
  using (exists(select 1 from public.funcionarios f where f.id = funcionario_id
    and public.pode_ver_funcionario(f.equipe, f.gestor_id)));

-- Bloqueia Trabalho e DSR em dia de férias, venha de onde vier o lançamento.
create or replace function public.bloquear_jornada_em_ferias()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.situacao in ('trabalho', 'folga') and exists(
    select 1 from public.ferias v
    where v.funcionario_id = new.funcionario_id and new.data >= v.inicio and new.data < v.retorno) then
    raise exception 'Funcionário de férias em %: não é possível lançar Trabalho nem DSR', to_char(new.data, 'DD/MM/YYYY')
      using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.bloquear_jornada_em_ferias() from public, anon, authenticated;

drop trigger if exists bloquear_jornada_em_ferias on public.jornadas;
create trigger bloquear_jornada_em_ferias before insert or update on public.jornadas
for each row execute function public.bloquear_jornada_em_ferias();

-- Grava um período de férias e apaga os lançamentos desses dias. Retorna {id, removidos}.
create or replace function public.salvar_ferias(p_funcionario uuid, p_inicio date, p_retorno date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_perfil text := public.meu_perfil(); v_func record; v_id uuid; v_removidos integer := 0;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '42501'; end if;
  if v_perfil is null or v_perfil not in ('geral', 'administrador', 'gestor') then
    raise exception 'Sem permissão para cadastrar férias' using errcode = '42501';
  end if;
  if p_funcionario is null or p_inicio is null or p_retorno is null then
    raise exception 'Informe o funcionário, o início e a volta das férias' using errcode = '22023';
  end if;
  if p_retorno - p_inicio < 20 then
    raise exception 'Férias de no mínimo 20 dias (volta a partir de %)', to_char(p_inicio + 20, 'DD/MM/YYYY') using errcode = '23514';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_funcionario::text, 0));
  select equipe, gestor_id into v_func from public.funcionarios where id = p_funcionario;
  if not found then raise exception 'Funcionário inexistente' using errcode = '23503'; end if;
  if not public.pode_gerir_funcionario(v_func.equipe, v_func.gestor_id) then
    raise exception 'Sem permissão para este funcionário' using errcode = '42501';
  end if;
  if exists(select 1 from public.ferias v where v.funcionario_id = p_funcionario
      and p_inicio < v.retorno and v.inicio < p_retorno) then
    raise exception 'Já existem férias cadastradas neste período para o funcionário' using errcode = '23505';
  end if;
  delete from public.jornadas j where j.funcionario_id = p_funcionario
    and j.data >= p_inicio and j.data < p_retorno and j.situacao in ('trabalho', 'folga');
  get diagnostics v_removidos = row_count;
  insert into public.ferias (funcionario_id, inicio, retorno) values (p_funcionario, p_inicio, p_retorno)
    returning id into v_id;
  return jsonb_build_object('id', v_id, 'removidos', v_removidos);
end $$;

-- Exclui um período de férias. Os dias voltam a ficar livres (sem lançamento).
create or replace function public.remover_ferias(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_perfil text := public.meu_perfil(); v_func record;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '42501'; end if;
  if v_perfil is null or v_perfil not in ('geral', 'administrador', 'gestor') then
    raise exception 'Sem permissão para excluir férias' using errcode = '42501';
  end if;
  select f.equipe, f.gestor_id into v_func from public.ferias v
    join public.funcionarios f on f.id = v.funcionario_id where v.id = p_id;
  if not found then return false; end if;
  if not public.pode_gerir_funcionario(v_func.equipe, v_func.gestor_id) then
    raise exception 'Sem permissão para este funcionário' using errcode = '42501';
  end if;
  delete from public.ferias where id = p_id;
  return found;
end $$;

revoke execute on function public.salvar_ferias(uuid, date, date), public.remover_ferias(uuid) from public, anon;
grant execute on function public.salvar_ferias(uuid, date, date), public.remover_ferias(uuid) to authenticated;

commit;
