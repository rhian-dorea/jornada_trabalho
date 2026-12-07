-- Aplicar uma vez no SQL Editor, após a 020.
-- Jornada de horário por funcionário: carga diária, almoço, entrada e início do almoço, em minutos inteiros.
-- Término do almoço e saída são calculados (não gravados): fim = início + almoço; saída = entrada + jornada + almoço.
-- Cada alteração cria uma vigência (vigente_desde); os dias anteriores mantêm a jornada da época.
-- Sem vigência cadastrada, o site usa o padrão da escala 5×2: 08:24 de jornada e 02:00 de almoço.
-- Quem grava: login geral (todos), administrador (próprio setor) e gestor (funcionários ligados a ele).
-- Gerente e funcionário apenas consultam.
begin;

do $$begin
  if to_regprocedure('public.pode_ver_funcionario(text,uuid)') is null then
    raise exception 'Aplique a 018 antes da 021';
  end if;
end $$;

-- Mesmas regras de bloqueio de js/jornada-horario.js. Devolve a mensagem do primeiro erro, ou null.
create or replace function public.horario_jornada_erro(
  p_carga integer, p_almoco integer, p_entrada integer, p_inicio_almoco integer
) returns text language plpgsql immutable set search_path = '' as $$
declare v_saida integer; v_carga_max constant integer := 600; v_dia constant integer := 1440;
begin
  if p_carga is null then return 'Informe a jornada diária no formato HH:mm.'; end if;
  if p_almoco is null then return 'Informe a duração do almoço no formato HH:mm.'; end if;
  if p_entrada is null then return 'Informe o horário de entrada no formato HH:mm.'; end if;
  if p_almoco > 0 and p_inicio_almoco is null then return 'Informe o horário de início do almoço no formato HH:mm.'; end if;
  if p_carga <= 0 then return 'A jornada diária deve ser maior que 00:00.'; end if;
  if p_carga > v_carga_max then return 'A jornada diária não pode passar de 10:00 (CLT, art. 59).'; end if;
  if p_almoco < 0 then return 'A duração do almoço não pode ser negativa.'; end if;
  if p_entrada < 0 or p_entrada >= v_dia then return 'Horário de entrada inválido.'; end if;
  if p_almoco > 0 and (p_inicio_almoco < 0 or p_inicio_almoco >= v_dia) then return 'Horário de início do almoço inválido.'; end if;
  if p_almoco > 0 and p_inicio_almoco <= p_entrada then return 'O almoço deve começar depois da entrada.'; end if;
  if p_almoco > 0 and p_inicio_almoco >= p_entrada + p_carga then return 'O almoço deve começar antes de completar a jornada.'; end if;
  v_saida := p_entrada + p_carga + p_almoco;
  if v_saida >= v_dia then return 'A saída passaria da meia-noite. Antecipe a entrada ou reduza a jornada ou o almoço.'; end if;
  if p_carga > 360 and p_almoco < 60 then return 'Jornada acima de 6h exige intervalo de pelo menos 1h (CLT, art. 71).'; end if;
  if p_carga > 240 and p_almoco < 15 then return 'Jornada acima de 4h exige intervalo de pelo menos 15min (CLT, art. 71, § 1º).'; end if;
  return null;
end $$;

create table public.horarios_jornada (
  id uuid primary key default gen_random_uuid(),
  funcionario_id uuid not null references public.funcionarios(id) on delete restrict,
  vigente_desde date not null,
  carga_min integer not null,
  almoco_min integer not null,
  entrada_min integer not null,
  inicio_almoco_min integer,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  criado_por uuid references auth.users(id),
  atualizado_por uuid references auth.users(id),
  unique (funcionario_id, vigente_desde),
  constraint horario_jornada_coerente
    check (public.horario_jornada_erro(carga_min, almoco_min, entrada_min, inicio_almoco_min) is null)
);
create trigger auditar_horarios_jornada after insert or update or delete on public.horarios_jornada
for each row execute function public.auditar_alteracao();

-- Leitura: quem vê o funcionário vê a jornada dele. Gravação só pelas funções abaixo.
alter table public.horarios_jornada enable row level security;
revoke all on public.horarios_jornada from public, anon, authenticated;
grant select on public.horarios_jornada to authenticated;
create policy horarios_jornada_ler on public.horarios_jornada for select to authenticated
  using (exists(select 1 from public.funcionarios f where f.id = funcionario_id
    and public.pode_ver_funcionario(f.equipe, f.gestor_id)));

create or replace function public.pode_gerir_horario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.meu_perfil() = 'geral', false) or public.pode_gerir_funcionario(p_equipe, p_gestor)
$$;

-- Data de hoje no fuso da operação: a vigência nunca começa no passado.
create or replace function public.hoje_operacao() returns date
language sql stable set search_path = '' as $$
  select (pg_catalog.now() at time zone 'America/Bahia')::date
$$;

-- Grava a mesma jornada para um ou vários funcionários a partir de p_vigente_desde (hoje ou depois).
-- Se já houver vigência na mesma data, ela é substituída. Devolve quantos funcionários foram gravados.
create or replace function public.salvar_horario_jornada(
  p_funcionarios uuid[], p_vigente_desde date, p_carga integer, p_almoco integer,
  p_entrada integer, p_inicio_almoco integer default null
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_perfil text := public.meu_perfil(); v_erro text; v_id uuid; v_ids uuid[]; v_func record; v_total integer := 0;
  v_inicio integer := case when p_almoco > 0 then p_inicio_almoco end;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '42501'; end if;
  if v_perfil is null or v_perfil not in ('geral', 'administrador', 'gestor') then
    raise exception 'Sem permissão para alterar a jornada' using errcode = '42501';
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_funcionarios) x where x is not null;
  if v_ids is null then
    raise exception 'Escolha ao menos um funcionário' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 5000 then
    raise exception 'No máximo 5000 funcionários por vez' using errcode = '22023';
  end if;
  if p_vigente_desde is null then raise exception 'Informe a data de início da vigência' using errcode = '22023'; end if;
  if p_vigente_desde < public.hoje_operacao() then
    raise exception 'A vigência não pode começar antes de hoje: a jornada dos dias passados é preservada.' using errcode = '22023';
  end if;
  v_erro := public.horario_jornada_erro(p_carga, p_almoco, p_entrada, v_inicio);
  if v_erro is not null then raise exception '%', v_erro using errcode = '23514'; end if;

  foreach v_id in array v_ids loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_id::text, 0));
    select nome, equipe, gestor_id, ativo into v_func from public.funcionarios where id = v_id;
    if not found then raise exception 'Funcionário inexistente' using errcode = '23503'; end if;
    if not public.pode_gerir_horario(v_func.equipe, v_func.gestor_id) then
      raise exception 'Sem permissão para alterar a jornada de %', v_func.nome using errcode = '42501';
    end if;
    if not v_func.ativo then
      raise exception '% está desativado; a jornada não pode ser alterada', v_func.nome using errcode = '42501';
    end if;
    insert into public.horarios_jornada(funcionario_id, vigente_desde, carga_min, almoco_min, entrada_min,
      inicio_almoco_min, criado_por, atualizado_por)
    values (v_id, p_vigente_desde, p_carga, p_almoco, p_entrada, v_inicio, auth.uid(), auth.uid())
    on conflict (funcionario_id, vigente_desde) do update set
      carga_min = excluded.carga_min, almoco_min = excluded.almoco_min, entrada_min = excluded.entrada_min,
      inicio_almoco_min = excluded.inicio_almoco_min, atualizado_por = auth.uid(), atualizado_em = pg_catalog.now()
      where (public.horarios_jornada.carga_min, public.horarios_jornada.almoco_min, public.horarios_jornada.entrada_min,
        public.horarios_jornada.inicio_almoco_min) is distinct from
        (excluded.carga_min, excluded.almoco_min, excluded.entrada_min, excluded.inicio_almoco_min);
    v_total := v_total + 1;
  end loop;
  return v_total;
end $$;

-- Cancela uma vigência que ainda não começou. Vigências já iniciadas fazem parte do histórico.
create or replace function public.remover_horario_jornada(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '42501'; end if;
  select h.id, h.vigente_desde, f.equipe, f.gestor_id into v
    from public.horarios_jornada h join public.funcionarios f on f.id = h.funcionario_id where h.id = p_id;
  if not found then raise exception 'Vigência não encontrada' using errcode = 'P0002'; end if;
  if not public.pode_gerir_horario(v.equipe, v.gestor_id) then
    raise exception 'Sem permissão para alterar a jornada' using errcode = '42501';
  end if;
  if v.vigente_desde <= public.hoje_operacao() then
    raise exception 'Só é possível cancelar vigências futuras; as já iniciadas ficam no histórico.' using errcode = '22023';
  end if;
  delete from public.horarios_jornada where id = p_id;
end $$;

revoke execute on function public.horario_jornada_erro(integer,integer,integer,integer),
  public.pode_gerir_horario(text,uuid), public.hoje_operacao(),
  public.salvar_horario_jornada(uuid[],date,integer,integer,integer,integer),
  public.remover_horario_jornada(uuid) from public, anon;
grant execute on function public.horario_jornada_erro(integer,integer,integer,integer),
  public.pode_gerir_horario(text,uuid), public.hoje_operacao(),
  public.salvar_horario_jornada(uuid[],date,integer,integer,integer,integer),
  public.remover_horario_jornada(uuid) to authenticated;

commit;
