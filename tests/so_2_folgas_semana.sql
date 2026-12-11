-- Banco de teste com migrações 001–030 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 030: o banco cobra só 2 DSR em cada semana de segunda a domingo. O mínimo do ciclo do regime
-- compensatório (dias × 2 ÷ 7) não vale mais, nem com a config_escala ou o funcionário marcados como compensatório.
begin;
insert into auth.users(id) values ('96000000-0000-4000-8000-000000000001');
insert into public.perfis(id,nome,perfil) values ('96000000-0000-4000-8000-000000000001','Geral','geral');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,ativo) values
  ('9600000f-0000-4000-8000-000000000001','Pessoa Teste','M','A','5001',true);

-- A 030 deixou a configuração na regra da empresa.
do $$
begin
  if public.config_escala_valor('regime_dsr') <> 'semanal' or public.config_escala_valor('meta_dez_2026') <> 'off' then
    raise exception 'Falha: a 030 deveria deixar regime_dsr = semanal e meta_dez_2026 = off';
  end if;
end $$;

-- Mesmo que alguém volte a config para o compensatório e o funcionário tenha a regra antiga gravada no ciclo
-- de 16/12/2026 a 15/01/2027 (a do erro relatado), vale 2 folgas por semana.
update public.config_escala set regras = regras || '{"regime_dsr":"ciclo","dia_inicio_ciclo":16}' where id = 1;
insert into public.regime_dsr_funcionario(funcionario_id,ciclo_inicio,regime)
  values ('9600000f-0000-4000-8000-000000000001', date '2026-12-16', 'compensatorio');
do $$
begin
  if public.regime_dsr_em('9600000f-0000-4000-8000-000000000001', date '2027-01-05') <> 'semanal' then
    raise exception 'Falha: regime_dsr_em deveria ser sempre semanal';
  end if;
end $$;

set local role authenticated;
set local request.jwt.claim.sub='96000000-0000-4000-8000-000000000001';
-- Trabalho de segunda a sexta de 16/12/2026 a 15/01/2027; feriados 25/12 e 01/01; sábados e domingos livres.
-- Cada semana fica com 2 folgas, mas o ciclo só tem 8 dias livres: o compensatório pediria 9 e bloquearia.
do $$
begin
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9600000f-0000-4000-8000-000000000001',
    'data', d::date, 'situacao', case when d::date in (date '2026-12-25', date '2027-01-01') then 'feriado' else 'trabalho' end))
    from generate_series(date '2026-12-16', date '2027-01-15', interval '1 day') d where extract(isodow from d) < 6), false);
exception when check_violation then
  raise exception 'Falha: semanas com 2 DSR bloqueadas (%)', sqlerrm;
end $$;

-- A regra da semana continua: trabalhar no sábado 09/01 deixa a semana de 04 a 10/01 com 1 DSR.
do $$
begin
  perform public.salvar_jornada('9600000f-0000-4000-8000-000000000001', date '2027-01-09', 'trabalho', null);
  raise exception 'Falha: semana com 1 DSR aceita';
exception when check_violation then
  if sqlerrm not like '%precisa de 2 DSR%' then raise; end if;
  if sqlerrm like '%compensatório%' then raise exception 'Falha: mensagem do regime compensatório (%)', sqlerrm; end if;
end $$;
select '2 folgas por semana no banco (030) OK' as resultado;
rollback;
