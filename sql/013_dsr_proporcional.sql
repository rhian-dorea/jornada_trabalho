-- Aplicar após 012. Altera as validações sem reescrever jornadas.
begin;
create or replace function public.periodos_dsr(p_data date)
returns table(inicio date, fim date, minimo integer)
language sql immutable strict set search_path = '' as $$
  with mes as (
    select (p_data - (extract(day from p_data)::integer - 1)) as primeiro
  ), limites as (
    select primeiro, (primeiro + interval '1 month')::date - 1 as ultimo from mes
  )
  select primeiro, ultimo, 4 from limites where ultimo < date '2026-12-01'
  union all
  select primeiro + s.deslocamento, least(primeiro + s.deslocamento + 6,date '2026-12-15'),
         case when s.deslocamento < 14 then 1 else 0 end
    from limites cross join generate_series(0,14,7) as s(deslocamento)
    where primeiro = date '2026-12-01'
  union all
  select greatest(primeiro,date '2026-12-16'), ultimo,
         ((ultimo - greatest(primeiro,date '2026-12-16') + 1) * 2 + 6) / 7
    from limites where ultimo >= date '2026-12-16'
$$;
revoke execute on function public.periodos_dsr(date) from public, anon, authenticated;
create or replace function public.dsr_minimo_mensal(p_data date) returns integer
language sql immutable strict set search_path = '' as $$
  select sum(minimo)::integer from public.periodos_dsr(p_data)
$$;
create or replace function public.validar_dsr_mensal_trigger() returns trigger
language plpgsql set search_path = '' as $$
declare v_inicio date; v_fim date; v_minimo integer; v_janela date; v_disponiveis integer;
begin
  if new.situacao not in ('trabalho','feriado') then return new; end if;
  if tg_op = 'UPDATE' then
    if old.situacao = new.situacao and old.funcionario_id = new.funcionario_id and old.data = new.data then
      return new;
    end if;
  end if;
  -- Mesmo bloqueio das RPCs para serializar a contagem por funcionário.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.funcionario_id::text,0));
  select inicio, fim, minimo into strict v_inicio, v_fim, v_minimo
    from public.periodos_dsr(new.data) where new.data between inicio and fim;
  select count(*) into v_disponiveis from pg_catalog.generate_series(0,v_fim-v_inicio) g(n)
    where not public.eh_feriado_nacional(v_inicio+g.n) and not exists(
      select 1 from public.jornadas where funcionario_id=new.funcionario_id
        and data=v_inicio+g.n and situacao in ('trabalho','feriado'));
  if v_disponiveis < v_minimo then
    raise exception 'Bloqueado: são obrigatórias % DSR no período de % a %. Restariam % dias para DSR.',v_minimo,to_char(v_inicio,'DD/MM/YY'),to_char(v_fim,'DD/MM/YY'),v_disponiveis
      using errcode='23514';
  end if;
  if new.situacao='trabalho' then
    for v_janela in select new.data+g.n from pg_catalog.generate_series(-6,0) g(n) loop
      if v_janela+6 >= date '2026-12-16' and
        (select count(*) from public.jornadas where funcionario_id=new.funcionario_id
          and situacao='trabalho' and data between v_janela and v_janela+6)=7 then
        raise exception 'Bloqueado: sete dias consecutivos não são permitidos na escala 5x2.' using errcode='23514';
      end if;
    end loop;
  end if;
  return new;
end $$;
commit;
