-- Banco de teste com migrações 001–028 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 028: ciclo no mês do calendário (dia_inicio_ciclo = 1). Dezembro/2026 é o mês da transição:
-- no regime compensatório o mínimo do ciclo conta de 16 a 31/12 (15 dias sem feriado; 16 dias × 2 ÷ 7 → 5).
-- Vale para o banco ANTES da 030: com a 030 o banco não usa mais o regime compensatório (tests/so_2_folgas_semana.sql).
begin;
insert into auth.users(id) values ('95000000-0000-4000-8000-000000000001');
insert into public.perfis(id,nome,perfil) values ('95000000-0000-4000-8000-000000000001','Geral','geral');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,ativo) values
  ('9500000f-0000-4000-8000-000000000001','Davi','M','A','5001',true),
  ('9500000f-0000-4000-8000-000000000002','Caio','M','A','5002',true);

-- Configuração e início do ciclo.
do $$
begin
  if (select regras->>'dia_inicio_ciclo' from public.config_escala where id = 1) <> '1' then
    raise exception 'Falha: a configuração deveria estar no mês do calendário';
  end if;
  if (select pg_get_expr(adbin, adrelid) from pg_attrdef where adrelid = 'public.config_escala'::regclass
        and adnum = (select attnum from pg_attribute where attrelid = 'public.config_escala'::regclass and attname = 'regras'))
     not like '%"dia_inicio_ciclo": 1%' then
    raise exception 'Falha: o padrão da coluna regras deveria ter dia_inicio_ciclo 1';
  end if;
  if public.inicio_ciclo_dsr(date '2026-12-20') <> date '2026-12-01' or public.inicio_ciclo_dsr(date '2027-01-31') <> date '2027-01-01'
     or public.inicio_ciclo_dsr(date '2027-02-01') <> date '2027-02-01' then
    raise exception 'Falha: início do ciclo no mês do calendário';
  end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub='95000000-0000-4000-8000-000000000001';
do $$
declare n integer;
begin
  -- Só o primeiro dia de um ciclo da nova escala: dezembro/2026 (contém 16/12) em diante.
  begin
    perform public.definir_regime_dsr(array['9500000f-0000-4000-8000-000000000001']::uuid[], date '2026-11-01', 'compensatorio');
    raise exception 'Falha: ciclo de novembro/2026 aceito';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.definir_regime_dsr(array['9500000f-0000-4000-8000-000000000001']::uuid[], date '2026-12-16', 'compensatorio');
    raise exception 'Falha: 16/12 não é o início de um ciclo no mês do calendário';
  exception when invalid_parameter_value then null; end;
  n := public.definir_regime_dsr(array['9500000f-0000-4000-8000-000000000001']::uuid[], date '2026-12-01', 'compensatorio');
  if n <> 1 then raise exception 'Falha: definir_regime_dsr em dezembro/2026 gravou %', n; end if;

  -- Davi no regime compensatório em dezembro/2026: de 1 a 15/12 o mínimo do ciclo não vale (regra antiga).
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9500000f-0000-4000-8000-000000000001',
    'data', d::date, 'situacao','trabalho')) from generate_series(date '2026-12-01', date '2026-12-06', interval '1 day') d), false);
  -- De 16 a 31/12 (25/12 é feriado): 15 dias, 5 DSR → no máximo 10 de trabalho, em quaisquer semanas.
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9500000f-0000-4000-8000-000000000001',
    'data', d, 'situacao','trabalho')) from unnest(array[date '2026-12-16', date '2026-12-17', date '2026-12-18', date '2026-12-19',
      date '2026-12-20', date '2026-12-21', date '2026-12-23', date '2026-12-24', date '2026-12-26', date '2026-12-27']) d), false);
  begin
    perform public.salvar_jornada('9500000f-0000-4000-8000-000000000001', date '2026-12-28', 'trabalho', null);
    raise exception 'Falha: 11º dia de trabalho de 16 a 31/12 aceito no regime compensatório';
  exception when check_violation then
    if sqlerrm not like '%ciclo de 16/12/26 a 31/12/26 precisa de 5 DSR%' then raise; end if;
  end;

end $$;

-- Caio sem registro, com a empresa no regime compensatório: janeiro/2027 (01/01 é feriado) tem 30 dias, 9 DSR.
reset role;
update public.config_escala set regras = regras || '{"regime_dsr":"ciclo"}' where id = 1;
set local role authenticated;
do $$
begin
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9500000f-0000-4000-8000-000000000002',
    'data', d::date, 'situacao','trabalho')) from generate_series(date '2027-01-04', date '2027-01-30', interval '1 day') d
    where extract(isodow from d) <> 7 and d not in (date '2027-01-09', date '2027-01-16', date '2027-01-23')), false);
  if (select count(*) from public.jornadas where funcionario_id = '9500000f-0000-4000-8000-000000000002') <> 21 then
    raise exception 'Falha: 21 dias de trabalho em janeiro deveriam caber';
  end if;
  begin
    perform public.salvar_jornada('9500000f-0000-4000-8000-000000000002', date '2027-01-02', 'trabalho', null);
    raise exception 'Falha: 22º dia de trabalho em janeiro aceito';
  exception when check_violation then
    if sqlerrm not like '%ciclo de 01/01/27 a 31/01/27 precisa de 9 DSR%' then raise; end if;
  end;
end $$;

select 'Ciclo no mês do calendário (028) OK';
rollback;
