-- Banco de teste com migrações 001–016 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
begin;
insert into auth.users(id) values
  ('20000000-0000-4000-8000-000000000001'), ('20000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003');
insert into public.perfis(id,nome,perfil) values
  ('20000000-0000-4000-8000-000000000001','Admin A','administrador'),
  ('20000000-0000-4000-8000-000000000002','Admin B','administrador'),
  ('20000000-0000-4000-8000-000000000003','Geral','geral');
insert into public.perfil_equipes values
  ('20000000-0000-4000-8000-000000000001','A',default),
  ('20000000-0000-4000-8000-000000000002','B',default);
set local role authenticated;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$declare pessoa public.funcionarios;
begin
  select * into pessoa from public.salvar_funcionario(null,'Pessoa A','F');
  perform public.salvar_jornada(pessoa.id,date '2026-12-01','trabalho',null);
end $$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000002';
select public.salvar_funcionario(null,'Pessoa B','M');
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000003';
do $$
declare pessoa uuid;
begin
  if (select count(*) from public.funcionarios)<>2 or (select count(*) from public.jornadas)<>1
    or not public.pode_ver_equipe('A') or not public.pode_ver_equipe('B')
    or public.pode_gerir_equipe('A') or public.pode_gerir_equipe('B')
    or public.configuracao_do_setor() is null then
    raise exception 'Login geral sem leitura de todos os setores ou com edição';
  end if;
  select id into pessoa from public.funcionarios where equipe='A';
  begin
    perform public.salvar_jornada(pessoa,date '2026-12-02','trabalho',null);
    raise exception 'Login geral alterou escala';
  exception when insufficient_privilege then null; end;
  begin
    perform public.salvar_funcionario(null,'Sem Setor','F');
    raise exception 'Login geral cadastrou funcionário sem setor';
  exception when invalid_parameter_value then null; end;
  perform public.salvar_funcionario(null,'Pessoa C','F','Analista','','  Setor Novo ');
  if (select equipe from public.funcionarios where nome='Pessoa C')<>'Setor Novo' then
    raise exception 'Login geral não cadastrou no setor escolhido';
  end if;
  perform public.salvar_funcionario(f.id,'Pessoa A','F','Supervisor','','B',true,f.atualizado_em)
    from public.funcionarios f where f.nome='Pessoa A';
  if (select equipe from public.funcionarios where nome='Pessoa A')<>'B' then
    raise exception 'Login geral não moveu funcionário de setor';
  end if;
end $$;
set local request.jwt.claim.sub='20000000-0000-4000-8000-000000000001';
do $$begin
  if exists(select 1 from public.funcionarios) then
    raise exception 'Setor A passou a ver outro setor';
  end if;
  begin
    perform public.salvar_funcionario(null,'Pessoa D','M','','','B');
    raise exception 'Administrador cadastrou em outro setor';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
