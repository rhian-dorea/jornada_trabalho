-- Reverte a 024: volta para 2 DSR em cada semana (regime_dsr = 'semanal') e para a validação da 017.
-- Não altera a escala já publicada (public.jornadas).
begin;

update public.config_escala set regras = regras || '{"regime_dsr":"semanal"}'::jsonb
  where id = 1 and regras->>'regime_dsr' = 'ciclo';

alter table public.config_escala drop constraint if exists config_escala_regras_validas;
alter table public.config_escala add constraint config_escala_regras_validas check (
    jsonb_typeof(regras) = 'object'
    and coalesce(regras->>'regime_dsr','semanal') in ('semanal','compensatorio')
    and coalesce(regras->>'meta_dez_2026','aviso') in ('obrigatoria','aviso','off')
    and coalesce(regras->>'comercio','false') in ('true','false')
    and case when coalesce(regras->>'jornada_min','480') ~ '^[0-9]{3}$'
      then (coalesce(regras->>'jornada_min','480'))::integer between 240 and 600 else false end
    -- Ciclo da escala na tela (16 = do dia 16 ao dia 15 do mês seguinte). A regra legal é semanal.
    and case when coalesce(regras->>'dia_inicio_ciclo','16') ~ '^[0-9]{1,2}$'
      then (coalesce(regras->>'dia_inicio_ciclo','16'))::integer between 1 and 28 else false end
  );

create or replace function public.validar_dsr_mensal_trigger() returns trigger
language plpgsql set search_path = '' as $$
declare v_inicio date; v_fim date; v_minimo integer; v_janela date; v_disponiveis integer;
  v_regime text; v_meta text; v_semana date; v_mensagem text;
begin
  if new.situacao not in ('trabalho','feriado') then return new; end if;
  if tg_op = 'UPDATE' then
    if old.situacao = new.situacao and old.funcionario_id = new.funcionario_id and old.data = new.data then
      return new;
    end if;
  end if;
  -- Mesmo bloqueio das RPCs para serializar a contagem por funcionário.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.funcionario_id::text,0));
  v_regime := coalesce(public.config_escala_valor('regime_dsr'),'semanal');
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

revoke execute on function public.validar_dsr_mensal_trigger() from public, anon, authenticated;
commit;
