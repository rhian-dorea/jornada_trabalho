-- Banco de teste com migrações 001–020 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 020: gerente vê todos os setores e gestores e não grava nada.
begin;
insert into auth.users(id) values
  ('80000000-0000-4000-8000-000000000001'), ('80000000-0000-4000-8000-000000000002');
insert into public.perfis(id,nome,perfil) values
  ('80000000-0000-4000-8000-000000000001','Gerente','gerente'),
  ('80000000-0000-4000-8000-000000000002','Gestor T20','gestor');
insert into public.gestores(id,nome,usuario_id) values
  ('8000000a-0000-4000-8000-000000000001','GESTOR T20','80000000-0000-4000-8000-000000000002');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,gestor_id) values
  ('8000000f-0000-4000-8000-000000000001','Ana','F','A','8001','8000000a-0000-4000-8000-000000000001'),
  ('8000000f-0000-4000-8000-000000000002','Bia','F','B','8002',null);
set local role authenticated;
set local request.jwt.claim.sub='80000000-0000-4000-8000-000000000001';
do $$begin
  if (select count(*) from public.funcionarios where nome in ('Ana','Bia')) <> 2
    or not public.pode_ver_equipe('A') or not public.pode_ver_equipe('B')
    or public.pode_gerir_equipe('A') or public.pode_gerir_funcionario('A','8000000a-0000-4000-8000-000000000001')
    or not exists(select 1 from public.gestores where nome='GESTOR T20') then
    raise exception 'Falha: visão do gerente';
  end if;
  begin
    perform public.salvar_jornada('8000000f-0000-4000-8000-000000000001',date '2027-02-01','trabalho',null);
    raise exception 'Falha: gerente lançou escala';
  exception when insufficient_privilege then null; end;
  begin
    perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object(
      'funcionario_id','8000000f-0000-4000-8000-000000000002','data','2027-02-01','situacao','folga')),false);
    raise exception 'Falha: gerente publicou escala';
  exception when insufficient_privilege then null; end;
  begin
    perform public.salvar_funcionario(null,'X','M','',null,'A');
    raise exception 'Falha: gerente cadastrou funcionário';
  exception when insufficient_privilege then null; end;
  begin
    perform public.definir_gestor('8000000f-0000-4000-8000-000000000002','8000000a-0000-4000-8000-000000000001');
    raise exception 'Falha: gerente trocou gestor';
  exception when insufficient_privilege then null; end;
end $$;
select 'Login gerente (020) OK' as resultado;
rollback;
