-- Banco de teste com migrações 001–022 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 022: o login geral lança, publica e corrige histórico de desativado em qualquer
-- setor, como o administrador; administrador segue o setor; gerente e funcionário continuam sem alterar.
begin;
insert into auth.users(id) values
  ('92000000-0000-4000-8000-000000000001'), ('92000000-0000-4000-8000-000000000002'),
  ('92000000-0000-4000-8000-000000000003'), ('92000000-0000-4000-8000-000000000004');
insert into public.perfis(id,nome,perfil) values
  ('92000000-0000-4000-8000-000000000001','Geral','geral'),
  ('92000000-0000-4000-8000-000000000002','Admin A','administrador'),
  ('92000000-0000-4000-8000-000000000003','Gerente','gerente'),
  ('92000000-0000-4000-8000-000000000004','Consulta A','funcionario');
insert into public.perfil_equipes values
  ('92000000-0000-4000-8000-000000000002','A',default),
  ('92000000-0000-4000-8000-000000000004','A',default);
insert into public.funcionarios(id,nome,sexo,equipe,matricula,ativo) values
  ('9200000f-0000-4000-8000-000000000001','Ana','F','A','2001',true),
  ('9200000f-0000-4000-8000-000000000002','Bia','F','B','2002',true),
  ('9200000f-0000-4000-8000-000000000003','Caio','M','B','2003',true);
set local role authenticated;

-- Geral: lança e publica em setores diferentes, sem vínculo de setor.
set local request.jwt.claim.sub='92000000-0000-4000-8000-000000000001';
do $$
declare v public.jornadas;
begin
  if not public.pode_gerir_funcionario('A', null) or not public.pode_gerir_funcionario('B', null) then
    raise exception 'Falha: geral sem permissão de gerir';
  end if;
  perform public.salvar_jornada('9200000f-0000-4000-8000-000000000001',date '2027-02-01','trabalho',null);
  v := public.salvar_jornada('9200000f-0000-4000-8000-000000000003',date '2027-02-01','trabalho',null);
  perform public.salvar_escala_lote(jsonb_build_array(
    jsonb_build_object('funcionario_id','9200000f-0000-4000-8000-000000000002','data','2027-02-01','situacao','trabalho'),
    jsonb_build_object('funcionario_id','9200000f-0000-4000-8000-000000000002','data','2027-02-02','situacao','folga')),false);
  if (select count(*) from public.jornadas) <> 4 then raise exception 'Falha: geral não lançou/publicou'; end if;
  if v.atualizado_por <> '92000000-0000-4000-8000-000000000001' then raise exception 'Falha: autor do lançamento'; end if;
end $$;

-- Caio é desativado: geral corrige o lançamento existente, mas não cria lançamento novo.
reset role;
update public.funcionarios set ativo = false where nome = 'Caio';
set local role authenticated;
set local request.jwt.claim.sub='92000000-0000-4000-8000-000000000001';
do $$
declare v public.jornadas;
begin
  select * into v from public.jornadas where funcionario_id='9200000f-0000-4000-8000-000000000003';
  v := public.salvar_jornada('9200000f-0000-4000-8000-000000000003',date '2027-02-01','folga',v.atualizado_em);
  if v.situacao <> 'folga' then raise exception 'Falha: geral não corrigiu histórico de desativado'; end if;
  begin
    perform public.salvar_jornada('9200000f-0000-4000-8000-000000000003',date '2027-02-03','trabalho',null);
    raise exception 'Falha: geral criou lançamento novo para desativado';
  exception when insufficient_privilege then null; end;
  begin
    perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object(
      'funcionario_id','9200000f-0000-4000-8000-000000000003','data','2027-02-04','situacao','trabalho')),false);
    raise exception 'Falha: geral publicou para desativado';
  exception when insufficient_privilege then null; end;
end $$;

-- Administrador continua restrito ao próprio setor.
set local request.jwt.claim.sub='92000000-0000-4000-8000-000000000002';
do $$begin
  perform public.salvar_jornada('9200000f-0000-4000-8000-000000000001',date '2027-02-02','folga',null);
  begin
    perform public.salvar_jornada('9200000f-0000-4000-8000-000000000002',date '2027-02-03','trabalho',null);
    raise exception 'Falha: administrador lançou fora do setor';
  exception when insufficient_privilege then null; end;
end $$;

-- Gerente e funcionário continuam só consultando.
set local request.jwt.claim.sub='92000000-0000-4000-8000-000000000003';
do $$begin
  begin
    perform public.salvar_jornada('9200000f-0000-4000-8000-000000000001',date '2027-02-05','trabalho',null);
    raise exception 'Falha: gerente lançou escala';
  exception when insufficient_privilege then null; end;
  begin
    perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object(
      'funcionario_id','9200000f-0000-4000-8000-000000000001','data','2027-02-05','situacao','trabalho')),false);
    raise exception 'Falha: gerente publicou escala';
  exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub='92000000-0000-4000-8000-000000000004';
do $$begin
  begin
    perform public.salvar_jornada('9200000f-0000-4000-8000-000000000001',date '2027-02-05','trabalho',null);
    raise exception 'Falha: funcionário lançou escala';
  exception when insufficient_privilege then null; end;
end $$;
select 'Geral altera escalas (022) OK' as resultado;
rollback;
