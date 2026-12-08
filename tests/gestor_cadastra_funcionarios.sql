-- Banco de teste com migrações 001–019 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 019: gestor cadastra (ligado a ele) e edita só os seus; administrador,
-- geral e consulta continuam como antes.
begin;
insert into auth.users(id) values
  ('60000000-0000-4000-8000-000000000001'), ('60000000-0000-4000-8000-000000000002'),
  ('60000000-0000-4000-8000-000000000003'), ('60000000-0000-4000-8000-000000000004'),
  ('60000000-0000-4000-8000-000000000005');
insert into public.perfis(id,nome,perfil) values
  ('60000000-0000-4000-8000-000000000001','Admin A','administrador'),
  ('60000000-0000-4000-8000-000000000002','Gestor Dois','gestor'),
  ('60000000-0000-4000-8000-000000000003','Gestor sem vínculo','gestor'),
  ('60000000-0000-4000-8000-000000000004','Geral','geral'),
  ('60000000-0000-4000-8000-000000000005','Consulta A','funcionario');
insert into public.perfil_equipes values
  ('60000000-0000-4000-8000-000000000001','A',default),
  ('60000000-0000-4000-8000-000000000005','A',default);
insert into public.gestores(id,nome,usuario_id) values
  ('6000000a-0000-4000-8000-000000000001','GESTOR 2 T19','60000000-0000-4000-8000-000000000002'),
  ('6000000a-0000-4000-8000-000000000002','GESTOR 3 T19',null);
insert into public.funcionarios(id,nome,sexo,equipe,matricula,gestor_id) values
  ('6000000f-0000-4000-8000-000000000001','Ana','F','A','9001','6000000a-0000-4000-8000-000000000001'),
  ('6000000f-0000-4000-8000-000000000002','Caio','M','A','9002','6000000a-0000-4000-8000-000000000002');
set local role authenticated;

-- Gestor: cadastra em qualquer setor, o novo fica ligado a ele e aparece na lista dele.
set local request.jwt.claim.sub='60000000-0000-4000-8000-000000000002';
do $$declare v public.funcionarios; ana public.funcionarios;
begin
  select * into v from public.salvar_funcionario(null,' Nova ','F','Despachante','9100',' B ');
  if v.gestor_id is distinct from '6000000a-0000-4000-8000-000000000001' or v.equipe <> 'B' or v.nome <> 'Nova' then
    raise exception 'Falha: cadastro do gestor %', row_to_json(v);
  end if;
  if (select string_agg(nome,',' order by nome) from public.funcionarios) is distinct from 'Ana,Nova' then
    raise exception 'Falha: gestor não vê o novo funcionário';
  end if;
  perform public.salvar_jornada(v.id,date '2027-03-01','trabalho',null);
  -- Edita e desativa a Ana (dele), inclusive mudando o setor; o gestor continua o mesmo.
  select * into ana from public.funcionarios where id='6000000f-0000-4000-8000-000000000001';
  select * into v from public.salvar_funcionario(ana.id,'Ana Lima','F','',ana.matricula,'C',false,ana.atualizado_em);
  if v.nome <> 'Ana Lima' or v.equipe <> 'C' or v.ativo or v.gestor_id is distinct from ana.gestor_id then
    raise exception 'Falha: edição do gestor %', row_to_json(v);
  end if;
  begin
    perform public.salvar_funcionario('6000000f-0000-4000-8000-000000000002','Caio X','M','',null,'A',true,null);
    raise exception 'Falha: gestor editou funcionário de outro gestor';
  exception when no_data_found then null; end;
  begin
    perform public.salvar_funcionario(null,'Sem setor','M');
    raise exception 'Falha: gestor cadastrou sem setor';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.definir_gestor('6000000f-0000-4000-8000-000000000002','6000000a-0000-4000-8000-000000000001');
    raise exception 'Falha: gestor trocou gestor';
  exception when insufficient_privilege then null; end;
end $$;

-- Gestor sem vínculo e consulta não cadastram.
set local request.jwt.claim.sub='60000000-0000-4000-8000-000000000003';
do $$begin
  perform public.salvar_funcionario(null,'X','M','',null,'A');
  raise exception 'Falha: gestor sem vínculo cadastrou';
exception when insufficient_privilege then null; end $$;
set local request.jwt.claim.sub='60000000-0000-4000-8000-000000000005';
do $$begin
  perform public.salvar_funcionario(null,'X','M','',null,'A');
  raise exception 'Falha: consulta cadastrou';
exception when insufficient_privilege then null; end $$;

-- Administrador: continua só no próprio setor; o cadastro dele sai sem gestor.
set local request.jwt.claim.sub='60000000-0000-4000-8000-000000000001';
do $$declare v public.funcionarios; caio public.funcionarios;
begin
  select * into v from public.salvar_funcionario(null,'Do admin','M');
  if v.equipe <> 'A' or v.gestor_id is not null then raise exception 'Falha: cadastro do admin %', row_to_json(v); end if;
  select * into caio from public.funcionarios where id='6000000f-0000-4000-8000-000000000002';
  perform public.salvar_funcionario(caio.id,'Caio','M','',caio.matricula,'A',true,caio.atualizado_em);
  begin
    perform public.salvar_funcionario(null,'Fora','M','',null,'B');
    raise exception 'Falha: admin cadastrou em outro setor';
  exception when insufficient_privilege then null; end;
end $$;

-- Geral: cadastra em qualquer setor, sem gestor.
set local request.jwt.claim.sub='60000000-0000-4000-8000-000000000004';
do $$declare v public.funcionarios;
begin
  select * into v from public.salvar_funcionario(null,'Do geral','F','',null,'Z');
  if v.equipe <> 'Z' or v.gestor_id is not null then raise exception 'Falha: cadastro do geral'; end if;
end $$;
select 'Gestor cadastra funcionários (019) OK' as resultado;
rollback;
