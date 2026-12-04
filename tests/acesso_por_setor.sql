-- Banco de teste com migrações 001–014 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
begin;
insert into auth.users(id) values
  ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002');
insert into public.perfis(id,nome,perfil) values
  ('10000000-0000-4000-8000-000000000001','Admin A','administrador'),
  ('10000000-0000-4000-8000-000000000002','Admin B','administrador');
insert into public.perfil_equipes values
  ('10000000-0000-4000-8000-000000000001','A',default),
  ('10000000-0000-4000-8000-000000000002','B',default);
set local role authenticated;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
select public.salvar_funcionario(null,'Pessoa B','F');
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000001';
do $$
declare pessoa public.funcionarios;
begin
  select * into pessoa from public.salvar_funcionario(null,'Pessoa A','F');
  perform public.salvar_jornada(pessoa.id,date '2026-12-01','trabalho',null);
  if pessoa.equipe <> 'A' or (select count(*) from public.funcionarios)<>1
    or (select count(*) from public.perfis)<>1 or (select count(*) from public.perfil_equipes)<>1
    or public.pode_gerir_equipe('B') or public.configuracao_do_setor() is null then
    raise exception 'Falha no isolamento de setores';
  end if;
  begin
    perform public.salvar_funcionario(pessoa.id,'Pessoa A','F','','','B');
    raise exception 'Transferência entre setores permitida';
  exception when insufficient_privilege then null; end;
  if has_function_privilege(current_user,'public.importar_csv(jsonb)','EXECUTE')
    or has_table_privilege(current_user,'public.auditoria','SELECT') then
    raise exception 'Acesso global indevido';
  end if;
end $$;
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
do $$begin
  if exists(select 1 from public.jornadas) or exists(select 1 from public.funcionarios where equipe<>'B') then
    raise exception 'Escala de outro setor visível';
  end if;
end $$;
rollback;
