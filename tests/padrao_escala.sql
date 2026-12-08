-- Banco de teste com migrações 001–023 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 023: padrão de escala por funcionário, com as permissões de lançar escala.
begin;
insert into auth.users(id) values
  ('93000000-0000-4000-8000-000000000001'), ('93000000-0000-4000-8000-000000000002'),
  ('93000000-0000-4000-8000-000000000003'), ('93000000-0000-4000-8000-000000000004');
insert into public.perfis(id,nome,perfil) values
  ('93000000-0000-4000-8000-000000000001','Geral','geral'),
  ('93000000-0000-4000-8000-000000000002','Admin A','administrador'),
  ('93000000-0000-4000-8000-000000000003','Gestor Dois','gestor'),
  ('93000000-0000-4000-8000-000000000004','Gerente','gerente');
insert into public.perfil_equipes values ('93000000-0000-4000-8000-000000000002','A',default);
insert into public.gestores(id,nome,usuario_id) values
  ('9300000a-0000-4000-8000-000000000001','GESTOR 2','93000000-0000-4000-8000-000000000003');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,gestor_id,ativo) values
  ('9300000f-0000-4000-8000-000000000001','Ana','F','A','3001',null,true),
  ('9300000f-0000-4000-8000-000000000002','Bia','F','B','3002','9300000a-0000-4000-8000-000000000001',true),
  ('9300000f-0000-4000-8000-000000000003','Caio','M','B','3003',null,false);
set local role authenticated;

-- Geral: grava em setores diferentes; repetir o mesmo padrão não conta como mudança.
set local request.jwt.claim.sub='93000000-0000-4000-8000-000000000001';
do $$
declare n integer;
begin
  n := public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000001','9300000f-0000-4000-8000-000000000002']::uuid[], '1111100');
  if n <> 2 then raise exception 'Falha: geral gravou %', n; end if;
  n := public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000001']::uuid[], '1111100');
  if n <> 0 then raise exception 'Falha: padrão igual contou como mudança'; end if;
  if (select count(*) from public.padroes_escala) <> 2 then raise exception 'Falha: geral não lê os padrões'; end if;
  begin
    perform public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000001']::uuid[], '1111110');
    raise exception 'Falha: aceitou 6 dias de trabalho';
  exception when check_violation then null; end;
  begin
    perform public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000001']::uuid[], '0000000');
    raise exception 'Falha: aceitou padrão sem dia de trabalho';
  exception when check_violation then null; end;
  begin
    perform public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000003']::uuid[], '1111100');
    raise exception 'Falha: desativado recebeu padrão';
  exception when insufficient_privilege then null; end;
  if not exists(select 1 from public.auditoria where tabela = 'padroes_escala') then raise exception 'Falha: sem auditoria'; end if;
end $$;

-- Administrador: só o próprio setor.
set local request.jwt.claim.sub='93000000-0000-4000-8000-000000000002';
do $$begin
  perform public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000001']::uuid[], '0111110');
  if (select dias from public.padroes_escala where funcionario_id='9300000f-0000-4000-8000-000000000001') <> '0111110' then
    raise exception 'Falha: administrador não alterou o próprio setor';
  end if;
  if (select count(*) from public.padroes_escala) <> 1 then raise exception 'Falha: administrador vê padrão de outro setor'; end if;
  begin
    perform public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000002']::uuid[], '1111100');
    raise exception 'Falha: administrador alterou outro setor';
  exception when insufficient_privilege then null; end;
end $$;

-- Gestor: só os funcionários ligados a ele; remove com p_dias nulo.
set local request.jwt.claim.sub='93000000-0000-4000-8000-000000000003';
do $$begin
  if (select count(*) from public.padroes_escala) <> 1 then raise exception 'Falha: gestor vê padrões de outros'; end if;
  if public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000002']::uuid[], null) <> 1 then
    raise exception 'Falha: gestor não removeu o padrão da Bia';
  end if;
  begin
    perform public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000001']::uuid[], '1111100');
    raise exception 'Falha: gestor alterou funcionário de outro gestor';
  exception when insufficient_privilege then null; end;
end $$;

-- Gerente: consulta, não grava.
set local request.jwt.claim.sub='93000000-0000-4000-8000-000000000004';
do $$begin
  begin
    perform public.salvar_padrao_escala(array['9300000f-0000-4000-8000-000000000001']::uuid[], '1111100');
    raise exception 'Falha: gerente gravou padrão';
  exception when insufficient_privilege then null; end;
end $$;
select 'Padrão de escala (023) OK' as resultado;
rollback;
