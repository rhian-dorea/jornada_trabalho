-- Banco de teste com migrações 001–021 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 021: validação, vigência sem efeito retroativo e permissões por perfil.
begin;
insert into auth.users(id) values
  ('91000000-0000-4000-8000-000000000001'), ('91000000-0000-4000-8000-000000000002'),
  ('91000000-0000-4000-8000-000000000003'), ('91000000-0000-4000-8000-000000000004');
insert into public.perfis(id,nome,perfil) values
  ('91000000-0000-4000-8000-000000000001','Geral','geral'),
  ('91000000-0000-4000-8000-000000000002','Gestor H','gestor'),
  ('91000000-0000-4000-8000-000000000003','Gerente','gerente'),
  ('91000000-0000-4000-8000-000000000004','Funcionário','funcionario');
insert into public.perfil_equipes(usuario_id,equipe) values ('91000000-0000-4000-8000-000000000004','A');
insert into public.gestores(id,nome,usuario_id) values
  ('9100000a-0000-4000-8000-000000000001','GESTOR H','91000000-0000-4000-8000-000000000002');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,gestor_id,ativo) values
  ('9100000f-0000-4000-8000-000000000001','Ana','F','A','9101','9100000a-0000-4000-8000-000000000001',true),
  ('9100000f-0000-4000-8000-000000000002','Bia','F','B','9102',null,true),
  ('9100000f-0000-4000-8000-000000000003','Caio','M','A','9103',null,false);
-- Vigência antiga (gravada pela administração do banco) para conferir que nada muda para trás.
insert into public.horarios_jornada(funcionario_id,vigente_desde,carga_min,almoco_min,entrada_min,inicio_almoco_min) values
  ('9100000f-0000-4000-8000-000000000001',date '2026-01-01',480,120,480,720);

do $$begin
  if public.horario_jornada_erro(504,120,480,720) is not null
    or public.horario_jornada_erro(540,120,480,720) is not null           -- 9h: só aviso no site
    or public.horario_jornada_erro(240,0,480,null) is not null
    or public.horario_jornada_erro(0,120,480,720) is null
    or public.horario_jornada_erro(-1,120,480,720) is null
    or public.horario_jornada_erro(504,-1,480,720) is null
    or public.horario_jornada_erro(601,60,360,600) is null
    or public.horario_jornada_erro(504,120,480,480) is null               -- almoço na entrada
    or public.horario_jornada_erro(504,120,480,984) is null               -- almoço às 16:24 (fim da jornada)
    or public.horario_jornada_erro(504,120,840,1080) is null              -- saída 24:24
    or public.horario_jornada_erro(504,30,480,720) is null                -- CLT 71
    or public.horario_jornada_erro(300,10,480,600) is null then
    raise exception 'Falha: regras de horario_jornada_erro';
  end if;
  begin
    insert into public.horarios_jornada(funcionario_id,vigente_desde,carga_min,almoco_min,entrada_min,inicio_almoco_min)
      values ('9100000f-0000-4000-8000-000000000002',date '2030-01-01',504,30,480,720);
    raise exception 'Falha: constraint aceitou intervalo incompatível';
  exception when check_violation then null; end;
end $$;

set local role authenticated;

-- Geral: grava vários funcionários de setores diferentes, a partir de hoje.
set local request.jwt.claim.sub='91000000-0000-4000-8000-000000000001';
do $$declare v integer;begin
  v := public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000001','9100000f-0000-4000-8000-000000000002',
    '9100000f-0000-4000-8000-000000000001']::uuid[], public.hoje_operacao(), 504, 120, 480, 720);
  if v <> 2 then raise exception 'Falha: geral gravou % funcionários', v; end if;
  -- Mesmo dia: substitui sem criar outra vigência.
  perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000002']::uuid[], public.hoje_operacao(), 480, 120, 480, 720);
  if (select count(*) from public.horarios_jornada where funcionario_id='9100000f-0000-4000-8000-000000000002') <> 1
    or (select carga_min from public.horarios_jornada where funcionario_id='9100000f-0000-4000-8000-000000000002') <> 480 then
    raise exception 'Falha: vigência do mesmo dia';
  end if;
  -- Histórico preservado: a vigência de 2026-01-01 continua igual.
  if (select carga_min from public.horarios_jornada where funcionario_id='9100000f-0000-4000-8000-000000000001'
      and vigente_desde=date '2026-01-01') <> 480 then
    raise exception 'Falha: histórico alterado';
  end if;
  begin
    perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000001']::uuid[], public.hoje_operacao()-1, 504, 120, 480, 720);
    raise exception 'Falha: vigência no passado aceita';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000001']::uuid[], public.hoje_operacao(), 504, 120, 480, 480);
    raise exception 'Falha: horário incoerente aceito';
  exception when check_violation then null; end;
  begin
    perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000003']::uuid[], public.hoje_operacao(), 504, 120, 480, 720);
    raise exception 'Falha: funcionário desativado aceito';
  exception when insufficient_privilege then null; end;
  begin
    perform public.salvar_horario_jornada(array[]::uuid[], public.hoje_operacao(), 504, 120, 480, 720);
    raise exception 'Falha: lista vazia aceita';
  exception when invalid_parameter_value then null; end;
  -- Vigência futura pode ser cancelada; a de hoje, não.
  perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000002']::uuid[], public.hoje_operacao()+30, 504, 120, 480, 720);
  perform public.remover_horario_jornada((select id from public.horarios_jornada
    where funcionario_id='9100000f-0000-4000-8000-000000000002' and vigente_desde=public.hoje_operacao()+30));
  begin
    perform public.remover_horario_jornada((select id from public.horarios_jornada
      where funcionario_id='9100000f-0000-4000-8000-000000000002' and vigente_desde=public.hoje_operacao()));
    raise exception 'Falha: vigência iniciada removida';
  exception when invalid_parameter_value then null; end;
end $$;

-- Gestor: só os funcionários ligados a ele.
set local request.jwt.claim.sub='91000000-0000-4000-8000-000000000002';
do $$begin
  if (select count(distinct funcionario_id) from public.horarios_jornada) <> 1 then
    raise exception 'Falha: gestor vê jornada fora do seu vínculo';
  end if;
  perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000001']::uuid[], public.hoje_operacao()+1, 480, 60, 540, 720);
  begin
    perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000002']::uuid[], public.hoje_operacao()+1, 480, 60, 540, 720);
    raise exception 'Falha: gestor alterou funcionário de outro gestor';
  exception when insufficient_privilege then null; end;
end $$;

-- Gerente: vê todos, não grava.
set local request.jwt.claim.sub='91000000-0000-4000-8000-000000000003';
do $$begin
  if (select count(distinct funcionario_id) from public.horarios_jornada) <> 2 then
    raise exception 'Falha: visão do gerente';
  end if;
  begin
    perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000002']::uuid[], public.hoje_operacao(), 504, 120, 480, 720);
    raise exception 'Falha: gerente gravou jornada';
  exception when insufficient_privilege then null; end;
end $$;

-- Funcionário (consulta): vê o próprio setor, não grava nem escreve direto na tabela.
set local request.jwt.claim.sub='91000000-0000-4000-8000-000000000004';
do $$begin
  if (select count(distinct funcionario_id) from public.horarios_jornada) <> 1 then
    raise exception 'Falha: visão do funcionário';
  end if;
  begin
    perform public.salvar_horario_jornada(array['9100000f-0000-4000-8000-000000000001']::uuid[], public.hoje_operacao(), 504, 120, 480, 720);
    raise exception 'Falha: funcionário gravou jornada';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.horarios_jornada(funcionario_id,vigente_desde,carga_min,almoco_min,entrada_min,inicio_almoco_min)
      values ('9100000f-0000-4000-8000-000000000001',date '2030-01-01',504,120,480,720);
    raise exception 'Falha: insert direto aceito';
  exception when insufficient_privilege then null; end;
end $$;
select 'Jornada de horário (021) OK' as resultado;
rollback;
