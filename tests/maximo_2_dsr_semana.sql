-- Banco de teste com migrações 001–031 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 031: no máximo 2 DSR em cada semana de segunda a domingo (a partir de 14/12/2026),
-- conferido no fim da gravação (troca de dia do DSR num lote funciona em qualquer ordem).
begin;
insert into auth.users(id) values ('97000000-0000-4000-8000-000000000001');
insert into public.perfis(id,nome,perfil) values ('97000000-0000-4000-8000-000000000001','Admin','administrador');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,ativo) values
  ('9700000f-0000-4000-8000-000000000001','Pessoa Teste','M','A','7001',true);
insert into public.perfil_equipes values ('97000000-0000-4000-8000-000000000001','A',default);
set local role authenticated;
set local request.jwt.claim.sub='97000000-0000-4000-8000-000000000001';

-- Semana 04–10/01/2027 com 2 DSR (sábado e domingo) e trabalho de segunda a sexta: aceita.
do $$
begin
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9700000f-0000-4000-8000-000000000001',
    'data', d::date, 'situacao', case when extract(isodow from d) >= 6 then 'folga' else 'trabalho' end))
    from generate_series(date '2027-01-04', date '2027-01-10', interval '1 day') d), false);
end $$;

-- 3º DSR na mesma semana: sábado e domingo 16 e 17/01 já são DSR; a quarta 13/01 recusa.
do $$
begin
  perform public.salvar_jornada('9700000f-0000-4000-8000-000000000001', date '2027-01-16', 'folga', null);
  perform public.salvar_jornada('9700000f-0000-4000-8000-000000000001', date '2027-01-17', 'folga', null);
  set constraints all immediate;
  perform public.salvar_jornada('9700000f-0000-4000-8000-000000000001', date '2027-01-13', 'folga', null);
  set constraints all immediate;   -- confere já (no site, a conferência acontece ao fim de cada gravação)
  raise exception 'Falha: 3º DSR na semana aceito';
exception when check_violation then
  if sqlerrm not like '%ficaria com 3 DSR. O máximo é 2 em cada semana de segunda a domingo%' then raise; end if;
end $$;

-- Trocar o dia do DSR num lote (sábado vira trabalho e quarta vira DSR), em qualquer ordem: aceito.
do $$
declare n integer;
begin
  perform public.salvar_escala_lote(jsonb_build_array(
    jsonb_build_object('funcionario_id','9700000f-0000-4000-8000-000000000001','data','2027-01-06','situacao','folga'),
    jsonb_build_object('funcionario_id','9700000f-0000-4000-8000-000000000001','data','2027-01-09','situacao','trabalho')), true);
  set constraints all immediate;
  select count(*) into n from public.jornadas where funcionario_id = '9700000f-0000-4000-8000-000000000001'
     and situacao = 'folga' and data between date '2027-01-04' and date '2027-01-10';
  if n <> 2 then raise exception 'Falha: troca do dia do DSR deixou % DSR', n; end if;
end $$;

-- Antes da semana de 14/12/2026 (regra antiga) e feriado não contam: sem bloqueio.
do $$
begin
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9700000f-0000-4000-8000-000000000001',
    'data', d::date, 'situacao', 'folga')) from generate_series(date '2026-12-07', date '2026-12-09', interval '1 day') d), false);
  set constraints all immediate;
exception when check_violation then
  raise exception 'Falha: semana anterior a 14/12 bloqueada (%)', sqlerrm;
end $$;
select 'Máximo de 2 DSR por semana (031) OK' as resultado;
rollback;
