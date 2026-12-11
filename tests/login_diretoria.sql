-- Banco de teste com migrações 001–034 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase. Dados fictícios.
-- Confere a migração 034: a diretoria lê escalas de todos os setores e gestores, mas não grava nada.
begin;
insert into auth.users(id) values ('34000000-0000-4000-8000-000000000001');
insert into public.perfis(id,nome,perfil) values ('34000000-0000-4000-8000-000000000001','Diretoria Teste','diretoria');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,ativo) values
  ('3400000f-0000-4000-8000-000000000001','Pessoa Setor A','M','SETOR A','3401',true),
  ('3400000f-0000-4000-8000-000000000002','Pessoa Setor B','F','SETOR B','3402',true);
insert into public.jornadas(funcionario_id,data,situacao) values
  ('3400000f-0000-4000-8000-000000000001','2026-12-01','trabalho'),
  ('3400000f-0000-4000-8000-000000000002','2026-12-01','trabalho');
set local role authenticated;
set local request.jwt.claim.sub='34000000-0000-4000-8000-000000000001';

-- Lê os dois setores (funcionários e jornadas) sem estar ligada a nenhum setor.
do $$
declare n_f integer; n_j integer;
begin
  select count(*) into n_f from public.funcionarios where matricula in ('3401','3402');
  select count(*) into n_j from public.jornadas where funcionario_id in
    ('3400000f-0000-4000-8000-000000000001','3400000f-0000-4000-8000-000000000002');
  if n_f <> 2 or n_j <> 2 then raise exception 'Falha: diretoria deveria ler os 2 setores (funcionários %, jornadas %)', n_f, n_j; end if;
end $$;

-- Não lança escala, não publica em lote e não cadastra funcionário.
do $$
begin
  perform public.salvar_jornada('3400000f-0000-4000-8000-000000000001', date '2026-12-02', 'trabalho', null);
  raise exception 'Falha: diretoria lançou escala';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object('funcionario_id','3400000f-0000-4000-8000-000000000001',
    'data','2026-12-03','situacao','trabalho')), false);
  raise exception 'Falha: diretoria publicou escala';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.salvar_funcionario(null, 'Novo Teste', 'M', '', null, 'SETOR A', true, null);
  raise exception 'Falha: diretoria cadastrou funcionário';
exception when insufficient_privilege then null;
end $$;
-- Nem grava direto na tabela.
do $$
begin
  insert into public.jornadas(funcionario_id,data,situacao) values ('3400000f-0000-4000-8000-000000000001','2026-12-04','trabalho');
  raise exception 'Falha: diretoria gravou direto em jornadas';
exception when insufficient_privilege then null;
end $$;
select 'Login da diretoria (034) OK' as resultado;
rollback;
