-- Reverte a 028: o ciclo volta a ser de 16 a 15 (dia_inicio_ciclo = 16) e as funções voltam às da 027. As regras de
-- DSR gravadas por mês (ciclo_inicio no dia 1º) ficam na tabela, mas deixam de valer. Não altera jornadas.
begin;

alter table public.config_escala alter column regras set default '{"regime_dsr":"semanal","meta_dez_2026":"aviso","comercio":false,"jornada_min":480,"dia_inicio_ciclo":16}'::jsonb;
update public.config_escala set regras = regras || '{"dia_inicio_ciclo":16}'::jsonb where id = 1;

create or replace function public.inicio_ciclo_dsr(p_data date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare v_dia integer := coalesce(public.config_escala_valor('dia_inicio_ciclo'),'16')::integer; v_inicio date;
begin
  v_inicio := pg_catalog.make_date(extract(year from p_data)::integer, extract(month from p_data)::integer, v_dia);
  if extract(day from p_data)::integer < v_dia then v_inicio := (v_inicio - interval '1 month')::date; end if;
  return v_inicio;
end $$;

create or replace function public.definir_regime_dsr(p_funcionarios uuid[], p_ciclo date, p_regime text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_perfil text := public.meu_perfil(); v_id uuid; v_func record; v_total integer := 0;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '42501'; end if;
  if v_perfil is null or v_perfil not in ('geral', 'administrador', 'gestor') then
    raise exception 'Sem permissão para definir a regra de DSR' using errcode = '42501';
  end if;
  if p_regime is null or p_regime not in ('semanal', 'compensatorio') then
    raise exception 'Regra de DSR inválida: use semanal ou compensatorio' using errcode = '22023';
  end if;
  if p_ciclo is null or p_ciclo <> public.inicio_ciclo_dsr(p_ciclo) or p_ciclo < date '2026-12-16' then
    raise exception 'Ciclo inválido: informe o primeiro dia de um ciclo a partir de 16/12/2026' using errcode = '22023';
  end if;
  if p_funcionarios is null or pg_catalog.cardinality(p_funcionarios) not between 1 and 5000 then
    raise exception 'Informe de 1 a 5000 funcionários' using errcode = '22023';
  end if;
  foreach v_id in array p_funcionarios loop
    select equipe, gestor_id into v_func from public.funcionarios where id = v_id;
    if not found then raise exception 'Funcionário inexistente' using errcode = '23503'; end if;
    if not public.pode_gerir_funcionario(v_func.equipe, v_func.gestor_id) then
      raise exception 'Sem permissão para este funcionário' using errcode = '42501';
    end if;
    insert into public.regime_dsr_funcionario as r (funcionario_id, ciclo_inicio, regime)
    values (v_id, p_ciclo, p_regime)
    on conflict (funcionario_id, ciclo_inicio) do update
      set regime = excluded.regime, atualizado_em = now(), atualizado_por = auth.uid()
      where r.regime is distinct from excluded.regime;
    v_total := v_total + 1;
  end loop;
  return v_total;
end $$;

create or replace function public.validar_dsr_mensal_trigger() returns trigger
language plpgsql set search_path = '' as $$
declare v_inicio date; v_fim date; v_minimo integer; v_janela date; v_disponiveis integer;
  v_regime text; v_meta text; v_semana date; v_mensagem text; v_dia integer;
begin
  if new.situacao not in ('trabalho','feriado') then return new; end if;
  if tg_op = 'UPDATE' then
    if old.situacao = new.situacao and old.funcionario_id = new.funcionario_id and old.data = new.data then
      return new;
    end if;
  end if;
  -- Mesmo bloqueio das RPCs para serializar a contagem por funcionário.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.funcionario_id::text,0));
  -- Regra do funcionário no ciclo da data (027); sem registro, a da config_escala.
  v_regime := public.regime_dsr_em(new.funcionario_id, new.data);
  v_meta := coalesce(public.config_escala_valor('meta_dez_2026'),'aviso');

  -- A. Regra legal sem ACT/CCT: 2 DSR em cada semana de segunda a domingo.
  -- Na semana da transição (14 a 20/12/2026), contam somente os dias a partir de 16/12.
  if v_regime = 'semanal' then
    v_semana := new.data - (extract(isodow from new.data)::integer - 1);
    if v_semana + 6 >= date '2026-12-16' then
      v_inicio := greatest(v_semana, date '2026-12-16');
      v_fim := v_semana + 6;
      select count(*) into v_disponiveis from pg_catalog.generate_series(0, v_fim - v_inicio) g(n)
        where not public.eh_feriado_funcionario(new.funcionario_id, v_inicio + g.n) and not exists(
          select 1 from public.jornadas where funcionario_id = new.funcionario_id
            and data = v_inicio + g.n and situacao in ('trabalho','feriado'));
      if v_disponiveis < 2 then
        raise exception 'Bloqueado: a semana de % a % precisa de 2 DSR (Portaria MTE 2.041/2026, art. 4º, § 1º). Restariam % dias para DSR.',
          pg_catalog.to_char(v_inicio,'DD/MM/YY'), pg_catalog.to_char(v_fim,'DD/MM/YY'), v_disponiveis
          using errcode = '23514';
      end if;
    end if;
  end if;

  -- A2. Regime compensatório (interno 'ciclo', migrações 024 e 027): sem mínimo por semana. Cada ciclo
  -- (de dia_inicio_ciclo até a véspera dele no mês seguinte; o primeiro é 16/12/2026 a 15/01/2027)
  -- precisa de ⌈dias × 2 ÷ 7⌉ DSR em quaisquer dias dele: 31 dias → 9, 28 dias → 8.
  -- Feriado não conta como DSR. Dias ainda sem lançamento contam como disponíveis.
  if v_regime = 'ciclo' then
    v_dia := coalesce(public.config_escala_valor('dia_inicio_ciclo'),'16')::integer;
    v_inicio := pg_catalog.make_date(extract(year from new.data)::integer, extract(month from new.data)::integer, v_dia);
    if extract(day from new.data)::integer < v_dia then v_inicio := (v_inicio - interval '1 month')::date; end if;
    v_fim := (v_inicio + interval '1 month')::date - 1;
    if v_inicio >= date '2026-12-16' then
      v_minimo := ceil((v_fim - v_inicio + 1) * 2 / 7.0)::integer;
      select count(*) into v_disponiveis from pg_catalog.generate_series(0, v_fim - v_inicio) g(n)
        where not public.eh_feriado_funcionario(new.funcionario_id, v_inicio + g.n) and not exists(
          select 1 from public.jornadas where funcionario_id = new.funcionario_id
            and data = v_inicio + g.n and situacao in ('trabalho','feriado'));
      if v_disponiveis < v_minimo then
        raise exception 'Bloqueado: no regime compensatório, o ciclo de % a % precisa de % DSR (dias do ciclo × 2 ÷ 7, arredondado para cima, em qualquer dia). Restariam % dias para DSR.',
          pg_catalog.to_char(v_inicio,'DD/MM/YY'), pg_catalog.to_char(v_fim,'DD/MM/YY'), v_minimo, v_disponiveis
          using errcode = '23514';
      end if;
    end if;
  end if;

  -- B. Metas por período: regime compensatório (ACT/CCT), meta histórica até nov/2026
  -- ou meta 1+1+5 de dez/2026 quando a empresa a tornar obrigatória.
  if v_regime = 'compensatorio' or new.data < date '2026-12-01'
     or (new.data <= date '2026-12-31' and v_meta = 'obrigatoria') then
    select inicio, fim, minimo into strict v_inicio, v_fim, v_minimo
      from public.periodos_dsr(new.data) where new.data between inicio and fim;
    select count(*) into v_disponiveis from pg_catalog.generate_series(0, v_fim - v_inicio) g(n)
      where not public.eh_feriado_funcionario(new.funcionario_id, v_inicio + g.n) and not exists(
        select 1 from public.jornadas where funcionario_id = new.funcionario_id
          and data = v_inicio + g.n and situacao in ('trabalho','feriado'));
    if v_disponiveis < v_minimo then
      v_mensagem := case
        when v_regime = 'compensatorio' then 'Bloqueado: o regime compensatório (ACT/CCT) exige %s DSR de %s a %s. Restariam %s dias para DSR.'
        when new.data < date '2026-12-01' then 'Bloqueado: são obrigatórias %s DSR no período de %s a %s. Restariam %s dias para DSR.'
        else 'Bloqueado pela meta da empresa (política interna, não exigida pela Portaria): %s DSR de %s a %s. Restariam %s dias para DSR.'
      end;
      raise exception '%', pg_catalog.format(v_mensagem, v_minimo,
        pg_catalog.to_char(v_inicio,'DD/MM/YY'), pg_catalog.to_char(v_fim,'DD/MM/YY'), v_disponiveis)
        using errcode = '23514';
    end if;
  end if;

  -- C. Sete dias consecutivos continuam proibidos.
  if new.situacao = 'trabalho' then
    for v_janela in select new.data + g.n from pg_catalog.generate_series(-6,0) g(n) loop
      if v_janela + 6 >= date '2026-12-16' and
        (select count(*) from public.jornadas where funcionario_id = new.funcionario_id
          and situacao = 'trabalho' and data between v_janela and v_janela + 6) = 7 then
        raise exception 'Bloqueado: sete dias consecutivos não são permitidos na escala 5x2.' using errcode = '23514';
      end if;
    end loop;
  end if;
  return new;
end $$;

revoke execute on function public.inicio_ciclo_dsr(date) from public, anon, authenticated;
revoke execute on function public.definir_regime_dsr(uuid[], date, text) from public, anon;
grant execute on function public.definir_regime_dsr(uuid[], date, text) to authenticated;
revoke execute on function public.validar_dsr_mensal_trigger() from public, anon, authenticated;

commit;
