-- Banco de teste com migrações 001–032 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 032: a semana de 14 a 20/12/2026 conta inteira para as 2 folgas (folga em 14 ou 15/12 vale).
begin;
insert into auth.users(id) values ('98000000-0000-4000-8000-000000000001');
insert into public.perfis(id,nome,perfil) values ('98000000-0000-4000-8000-000000000001','Admin','administrador');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,ativo) values
  ('9800000f-0000-4000-8000-000000000001','Pessoa Teste','M','A','8001',true),
  ('9800000f-0000-4000-8000-000000000002','Pessoa Teste Dois','F','A','8002',true);
insert into public.perfil_equipes values ('98000000-0000-4000-8000-000000000001','A',default);
set local role authenticated;
set local request.jwt.claim.sub='98000000-0000-4000-8000-000000000001';

-- Folgas na segunda 14 e no domingo 20/12; trabalho de 15 a 19/12: aceito (antes da 032, o banco via 1 folga em 16–20).
do $$
begin
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9800000f-0000-4000-8000-000000000001',
    'data', d::date, 'situacao', case when d::date in (date '2026-12-14', date '2026-12-20') then 'folga' else 'trabalho' end))
    from generate_series(date '2026-12-14', date '2026-12-20', interval '1 day') d), false);
exception when check_violation then
  raise exception 'Falha: folga em 14/12 não contou na semana de 14 a 20/12 (%)', sqlerrm;
end $$;

-- Semana de 14 a 20/12 com 1 folga só (sábado 19): recusado.
do $$
begin
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9800000f-0000-4000-8000-000000000002',
    'data', d::date, 'situacao', case when d::date = date '2026-12-19' then 'folga' else 'trabalho' end))
    from generate_series(date '2026-12-14', date '2026-12-20', interval '1 day') d), false);
  raise exception 'Falha: semana de 14 a 20/12 com 1 folga aceita';
exception when check_violation then
  if sqlerrm not like '%semana de 14/12/26 a 20/12/26 precisa de 2 DSR%' then raise; end if;
end $$;
select 'Semana de 14/12 inteira no banco (032) OK' as resultado;
rollback;
