-- 032: o banco cobra as 2 folgas por semana na semana inteira de segunda a domingo a partir de 14/12/2026, como o site.
-- Antes (017 a 028), na semana de 14 a 20/12 o banco contava só os dias a partir de 16/12. Uma folga lançada em
-- 14 ou 15/12 (segunda ou terça) não contava, e a publicação parava com "Bloqueado: a semana de 16/12/26 a 20/12/26
-- precisa de 2 DSR ... Restariam 1 dias para DSR".
-- Também a regra de 7 dias seguidos passa a olhar a partir de 14/12. O resto da função é igual ao da 028. O regime
-- compensatório continua sem uso: a 030 faz regime_dsr_em() devolver sempre 'semanal'.
-- Pode rodar mais de uma vez e não altera lançamentos. Desfazer: sql/032_rollback.sql (volta à função da 028).
begin;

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

  -- A. Regra da empresa: 2 DSR em cada semana de segunda a domingo, a partir da semana de 14/12/2026 (032: a semana
  -- de 14 a 20/12 conta inteira, como no site; antes contavam só os dias a partir de 16/12).
  if v_regime = 'semanal' then
    v_semana := new.data - (extract(isodow from new.data)::integer - 1);
    if v_semana >= date '2026-12-14' then
      v_inicio := v_semana;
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
  -- (o mês do calendário, com dia_inicio_ciclo = 1; em dezembro/2026 conta só de 16/12 em diante: 16 dias → 5)
  -- precisa de ⌈dias × 2 ÷ 7⌉ DSR em quaisquer dias dele: 31 dias → 9, 28 dias → 8.
  -- Feriado não conta como DSR. Dias ainda sem lançamento contam como disponíveis.
  if v_regime = 'ciclo' then
    v_dia := coalesce(public.config_escala_valor('dia_inicio_ciclo'),'1')::integer;
    v_inicio := pg_catalog.make_date(extract(year from new.data)::integer, extract(month from new.data)::integer, v_dia);
    if extract(day from new.data)::integer < v_dia then v_inicio := (v_inicio - interval '1 month')::date; end if;
    v_fim := (v_inicio + interval '1 month')::date - 1;
    -- Ciclo da transição: 1 a 15/12/2026 seguem a regra antiga; o mínimo do ciclo vale de 16/12 em diante.
    v_inicio := greatest(v_inicio, date '2026-12-16');
    if v_fim >= date '2026-12-16' and new.data >= v_inicio then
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
      if v_janela + 6 >= date '2026-12-14' and
        (select count(*) from public.jornadas where funcionario_id = new.funcionario_id
          and situacao = 'trabalho' and data between v_janela and v_janela + 6) = 7 then
        raise exception 'Bloqueado: sete dias consecutivos não são permitidos na escala 5x2.' using errcode = '23514';
      end if;
    end loop;
  end if;
  return new;
end $$;

revoke execute on function public.validar_dsr_mensal_trigger() from public, anon, authenticated;
comment on function public.validar_dsr_mensal_trigger() is
  'Mínimo de 2 DSR por semana de segunda a domingo a partir de 14/12/2026 (032), regime/metas e 7 dias seguidos.';

commit;
