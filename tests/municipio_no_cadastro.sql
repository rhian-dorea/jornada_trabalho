-- Banco de teste com migrações 001–033 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase. Dados fictícios.
-- Confere a migração 033: a tela Funcionários grava a cidade (município) no cadastro.
begin;
insert into auth.users(id) values
  ('29000000-0000-4000-8000-000000000001'), ('29000000-0000-4000-8000-000000000002'),
  ('29000000-0000-4000-8000-000000000003');
insert into public.perfis(id,nome,perfil) values
  ('29000000-0000-4000-8000-000000000001','Geral T29','geral'),
  ('29000000-0000-4000-8000-000000000002','Gestor T29','gestor'),
  ('29000000-0000-4000-8000-000000000003','Consulta T29','funcionario');
insert into public.perfil_equipes values ('29000000-0000-4000-8000-000000000003','A',default);
insert into public.gestores(id,nome,usuario_id) values
  ('2900000a-0000-4000-8000-000000000001','GESTOR T29','29000000-0000-4000-8000-000000000002'),
  ('2900000a-0000-4000-8000-000000000002','OUTRO GESTOR T29',null);
insert into public.funcionarios(id,nome,sexo,equipe,municipio,gestor_id) values
  ('2900000f-0000-4000-8000-000000000001','Outro','M','A','CIDADE Z','2900000a-0000-4000-8000-000000000002');
set local role authenticated;

-- Geral: cadastra com cidade, edita sem informar (mantém), troca, limpa e recusa mais de 80 caracteres.
set local request.jwt.claim.sub='29000000-0000-4000-8000-000000000001';
do $$declare v public.funcionarios;
begin
  select * into v from public.salvar_funcionario(null,'Pessoa T29','F','Analista',null,'A',true,null,'  Cidade X  ');
  if v.municipio is distinct from 'Cidade X' then raise exception 'cadastro sem a cidade: %', v.municipio; end if;
  -- Site antigo (8 parâmetros): a cidade fica como está.
  select * into v from public.salvar_funcionario(v.id,'Pessoa T29','F','Analista',null,'A',true,v.atualizado_em);
  if v.municipio is distinct from 'Cidade X' then raise exception 'chamada sem p_municipio apagou a cidade'; end if;
  select * into v from public.salvar_funcionario(v.id,'Pessoa T29','F','Analista',null,'A',true,v.atualizado_em,'Cidade Y');
  if v.municipio is distinct from 'Cidade Y' then raise exception 'não trocou a cidade'; end if;
  select * into v from public.salvar_funcionario(v.id,'Pessoa T29','F','Analista',null,'A',true,v.atualizado_em,'   ');
  if v.municipio is not null then raise exception 'não limpou a cidade'; end if;
  begin
    perform public.salvar_funcionario(v.id,'Pessoa T29','F','Analista',null,'A',true,v.atualizado_em,repeat('x',81));
    raise exception 'aceitou cidade com 81 caracteres';
  exception when invalid_parameter_value then null; end;
end $$;

-- Gestor: grava a cidade dos seus; não altera funcionário de outro gestor.
set local request.jwt.claim.sub='29000000-0000-4000-8000-000000000002';
do $$declare v public.funcionarios;
begin
  select * into v from public.salvar_funcionario(null,'Nova T29','F','',null,'B',true,null,'Cidade W');
  if v.municipio is distinct from 'Cidade W' or v.gestor_id is distinct from '2900000a-0000-4000-8000-000000000001' then
    raise exception 'gestor não cadastrou com a cidade';
  end if;
  -- O gestor nem enxerga o funcionário do outro gestor: a edição responde "não encontrado".
  begin
    perform public.salvar_funcionario('2900000f-0000-4000-8000-000000000001','Outro','M','',null,'A',true,null,'Cidade K');
    raise exception 'gestor alterou funcionário de outro gestor';
  exception when no_data_found then null; end;
end $$;

-- Consulta: sem permissão.
set local request.jwt.claim.sub='29000000-0000-4000-8000-000000000003';
do $$begin
  perform public.salvar_funcionario(null,'X','M','',null,'A',true,null,'Cidade Q');
  raise exception 'consulta cadastrou funcionário';
exception when insufficient_privilege then null; end $$;

reset role;
do $$begin
  if (select municipio from public.funcionarios where id='2900000f-0000-4000-8000-000000000001') is distinct from 'CIDADE Z' then
    raise exception 'cidade de outro gestor foi alterada';
  end if;
  if has_function_privilege('anon','public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz,text)','execute') then
    raise exception 'anon pode executar salvar_funcionario';
  end if;
  if to_regprocedure('public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz)') is not null then
    raise exception 'a versão antiga (8 parâmetros) continua no banco';
  end if;
end $$;
select 'Cidade no cadastro (033) OK' as resultado;
rollback;
