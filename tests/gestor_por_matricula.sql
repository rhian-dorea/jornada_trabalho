-- Banco de teste com migrações 001–018 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 018: gestor vê e altera só os funcionários ligados a ele, em qualquer setor;
-- administrador segue o setor; geral vê todos; definir_gestor respeita cada perfil.
begin;
insert into auth.users(id) values
  ('40000000-0000-4000-8000-000000000001'), ('40000000-0000-4000-8000-000000000002'),
  ('40000000-0000-4000-8000-000000000003'), ('40000000-0000-4000-8000-000000000004'),
  ('40000000-0000-4000-8000-000000000005');
insert into public.perfis(id,nome,perfil) values
  ('40000000-0000-4000-8000-000000000001','Admin A','administrador'),
  ('40000000-0000-4000-8000-000000000002','Gestor Dois','gestor'),
  ('40000000-0000-4000-8000-000000000003','Gestor Três','gestor'),
  ('40000000-0000-4000-8000-000000000004','Geral','geral'),
  ('40000000-0000-4000-8000-000000000005','Gestor sem vínculo','gestor');
-- Gestor Dois ainda tem o vínculo antigo com o setor A: não deve dar acesso a ninguém de A.
insert into public.perfil_equipes values
  ('40000000-0000-4000-8000-000000000001','A',default),
  ('40000000-0000-4000-8000-000000000002','A',default);
insert into public.gestores(id,nome,usuario_id) values
  ('4000000a-0000-4000-8000-000000000001','GESTOR 2','40000000-0000-4000-8000-000000000002'),
  ('4000000a-0000-4000-8000-000000000002','GESTOR 3','40000000-0000-4000-8000-000000000003'),
  ('4000000a-0000-4000-8000-000000000003','FRANCISLAN',null);
insert into public.funcionarios(id,nome,sexo,equipe,matricula,gestor_id) values
  ('4000000f-0000-4000-8000-000000000001','Ana','F','A','1001','4000000a-0000-4000-8000-000000000001'),
  ('4000000f-0000-4000-8000-000000000002','Bia','F','B','1002','4000000a-0000-4000-8000-000000000001'),
  ('4000000f-0000-4000-8000-000000000003','Caio','M','A','1003','4000000a-0000-4000-8000-000000000002'),
  ('4000000f-0000-4000-8000-000000000004','Davi','M','A','1004',null);
set local role authenticated;

-- Gestor 2: vê Ana (setor A) e Bia (setor B), que são dele; não vê Caio nem Davi, do setor A.
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000002';
do $$begin
  if (select string_agg(nome,',' order by nome) from public.funcionarios) is distinct from 'Ana,Bia' then
    raise exception 'Falha: gestor vê %', (select string_agg(nome,',' order by nome) from public.funcionarios);
  end if;
  perform public.salvar_jornada('4000000f-0000-4000-8000-000000000002',date '2027-01-04','trabalho',null);
  perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object(
    'funcionario_id','4000000f-0000-4000-8000-000000000001','data','2027-01-04','situacao','trabalho')),false);
  if (select count(*) from public.jornadas) <> 2 then raise exception 'Falha: gestor não lançou para os seus'; end if;
  begin
    perform public.salvar_jornada('4000000f-0000-4000-8000-000000000004',date '2027-01-04','trabalho',null);
    raise exception 'Falha: gestor lançou para funcionário sem gestor do próprio setor';
  exception when insufficient_privilege then null; end;
  begin
    perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object(
      'funcionario_id','4000000f-0000-4000-8000-000000000003','data','2027-01-04','situacao','trabalho')),false);
    raise exception 'Falha: gestor publicou para funcionário de outro gestor';
  exception when insufficient_privilege then null; end;
  begin
    perform public.definir_gestor('4000000f-0000-4000-8000-000000000004','4000000a-0000-4000-8000-000000000001');
    raise exception 'Falha: gestor puxou funcionário para si';
  exception when insufficient_privilege then null; end;
  if public.configuracao_do_setor() is null then raise exception 'Falha: gestor sem configuração'; end if;
end $$;

-- Gestor 3 vê só Caio e as jornadas dele (nenhuma); gestor sem vínculo não vê ninguém.
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000003';
do $$begin
  if (select string_agg(nome,',') from public.funcionarios) is distinct from 'Caio'
    or exists(select 1 from public.jornadas) then raise exception 'Falha: visão do Gestor 3'; end if;
end $$;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000005';
do $$begin
  if exists(select 1 from public.funcionarios) then raise exception 'Falha: gestor sem vínculo vê funcionários'; end if;
end $$;

-- Administrador do setor A: vê e lança para todo o setor A; troca gestor só no próprio setor.
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000001';
do $$begin
  if (select string_agg(nome,',' order by nome) from public.funcionarios) is distinct from 'Ana,Caio,Davi' then
    raise exception 'Falha: administrador vê %', (select string_agg(nome,',' order by nome) from public.funcionarios);
  end if;
  perform public.salvar_jornada('4000000f-0000-4000-8000-000000000004',date '2027-01-04','trabalho',null);
  perform public.definir_gestor('4000000f-0000-4000-8000-000000000004','4000000a-0000-4000-8000-000000000002');
  begin
    perform public.definir_gestor('4000000f-0000-4000-8000-000000000002',null);
    raise exception 'Falha: administrador trocou gestor em outro setor';
  exception when insufficient_privilege then null; end;
  begin
    perform public.definir_gestor('4000000f-0000-4000-8000-000000000003','4000000a-0000-4000-8000-0000000000ff');
    raise exception 'Falha: aceitou gestor inexistente';
  exception when invalid_parameter_value then null; end;
end $$;

-- Geral: vê todos, troca gestor de qualquer setor, não lança escala.
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000004';
do $$begin
  if (select count(*) from public.funcionarios) <> 4 then raise exception 'Falha: geral não vê todos'; end if;
  perform public.definir_gestor('4000000f-0000-4000-8000-000000000002','4000000a-0000-4000-8000-000000000002');
  begin
    perform public.salvar_jornada('4000000f-0000-4000-8000-000000000002',date '2027-01-05','trabalho',null);
    raise exception 'Falha: geral lançou escala';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.gestores) <> 3 then raise exception 'Falha: lista de gestores'; end if;
end $$;

-- Depois das trocas: Gestor 3 passa a ver Bia (setor B) e Davi; Gestor 2 fica só com Ana.
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000003';
do $$begin
  if (select string_agg(nome,',' order by nome) from public.funcionarios) is distinct from 'Bia,Caio,Davi' then
    raise exception 'Falha: Gestor 3 após trocas vê %', (select string_agg(nome,',' order by nome) from public.funcionarios);
  end if;
end $$;
-- Gestor inativo perde o acesso.
reset role;
update public.gestores set ativo = false where nome = 'GESTOR 2';
set local role authenticated;
set local request.jwt.claim.sub='40000000-0000-4000-8000-000000000002';
do $$begin
  if exists(select 1 from public.funcionarios) then raise exception 'Falha: gestor inativo ainda vê'; end if;
end $$;
select 'Gestor por matrícula (018) OK' as resultado;
rollback;
