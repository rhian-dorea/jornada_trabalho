-- Banco de teste com migrações 001–018 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 017 no modelo de setores: publicação por gestor/administrador do setor,
-- login geral sem publicar, importação por setor e regra semanal sem ACT/CCT.
begin;
insert into auth.users(id) values
  ('30000000-0000-4000-8000-000000000001'), ('30000000-0000-4000-8000-000000000002'),
  ('30000000-0000-4000-8000-000000000003'), ('30000000-0000-4000-8000-000000000004');
insert into public.perfis(id,nome,perfil) values
  ('30000000-0000-4000-8000-000000000001','Admin ITB','administrador'),
  ('30000000-0000-4000-8000-000000000002','Gestor ITB','gestor'),
  ('30000000-0000-4000-8000-000000000003','Admin PGU','administrador'),
  ('30000000-0000-4000-8000-000000000004','Geral','geral');
insert into public.perfil_equipes values
  ('30000000-0000-4000-8000-000000000001','ITB · REDE',default),
  ('30000000-0000-4000-8000-000000000002','ITB · REDE',default),
  ('30000000-0000-4000-8000-000000000003','PGU · GPON',default);
set local role authenticated;

-- Login geral importa a planilha de todos os setores, mas não publica escala.
set local request.jwt.claim.sub='30000000-0000-4000-8000-000000000004';
do $$
declare v jsonb; v_id uuid;
begin
  v := public.importar_funcionarios('[
    {"nome":"Ana Rede","sexo":"F","cargo":"Instaladora","equipe":"ITB · REDE","matricula":"7001"},
    {"nome":"Bruno Rede","sexo":"M","cargo":"Técnico","equipe":"ITB · REDE","matricula":"7002"},
    {"nome":"Caio Gpon","sexo":"M","cargo":"Operador","equipe":"PGU · GPON","matricula":"7003"}]');
  if (v->>'inseridos')::int <> 3 then raise exception 'Falha: geral importou %', v; end if;
  begin
    perform public.importar_funcionarios('[{"nome":"Sem Setor","sexo":"M","cargo":"X"}]');
    raise exception 'Falha: importou sem setor';
  exception when invalid_parameter_value then null; end;
  select id into v_id from public.funcionarios where matricula='7002';
  begin
    perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object('funcionario_id',v_id,'data','2027-01-04','situacao','trabalho')),false);
    raise exception 'Falha: login geral publicou escala';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.config_escala) <> 1 then raise exception 'Falha: geral não lê config_escala'; end if;
end $$;

-- Administrador importa só o próprio setor e não puxa pessoa de outro setor pela matrícula.
set local request.jwt.claim.sub='30000000-0000-4000-8000-000000000001';
do $$
declare v jsonb;
begin
  v := public.importar_funcionarios('[{"nome":"Dora Rede","sexo":"F","cargo":"Instaladora","equipe":"ITB · REDE","matricula":"7004"}]');
  if (v->>'inseridos')::int <> 1 then raise exception 'Falha: admin não importou no próprio setor'; end if;
  begin
    perform public.importar_funcionarios('[{"nome":"Eva Gpon","sexo":"F","cargo":"X","equipe":"PGU · GPON"}]');
    raise exception 'Falha: admin importou em outro setor';
  exception when insufficient_privilege then null; end;
  begin
    perform public.importar_funcionarios('[{"nome":"Caio Gpon","sexo":"M","cargo":"X","equipe":"ITB · REDE","matricula":"7003"}]');
    raise exception 'Falha: admin moveu pessoa de outro setor pela matrícula';
  exception when insufficient_privilege then null; end;
  if (select count(*) from public.funcionarios) <> 3 then raise exception 'Falha: admin enxerga outro setor'; end if;
end $$;

-- 018: o gestor publica para os funcionários ligados a ele (Ana e Bruno), não por setor.
reset role;
insert into public.gestores(id,nome,usuario_id) values
  ('30000000-0000-4000-8000-0000000000a2','Gestor ITB','30000000-0000-4000-8000-000000000002');
update public.funcionarios set gestor_id='30000000-0000-4000-8000-0000000000a2' where matricula in ('7001','7002');
set local role authenticated;

-- Gestor publica o seg–sex de dezembro (4 DSR em 16–31) para os seus; não publica para outros.
set local request.jwt.claim.sub='30000000-0000-4000-8000-000000000002';
do $$
declare v jsonb; v_bruno uuid; v_ana uuid; v_caio uuid;
begin
  select id into v_bruno from public.funcionarios where matricula='7002';
  select id into v_ana from public.funcionarios where matricula='7001';
  v := public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id',v_bruno,'data',d,'situacao',
      case when d in (date '2026-12-25',date '2027-01-01') then 'feriado' when extract(isodow from d)>=6 then 'folga' else 'trabalho' end))
    from generate_series(date '2026-12-14',date '2027-01-03',interval '1 day') g(t), lateral (select t::date d) x),false);
  if (v->>'inseridos')::int <> 21 then raise exception 'Falha: gestor publicou %', v; end if;
  -- Caso 1: cinco folgas em 16–20/12 não liberam a semana do Natal sem DSR.
  perform public.salvar_jornada(v_ana,d,'folga',null) from generate_series(date '2026-12-16',date '2026-12-20',interval '1 day') g(t), lateral (select t::date d) x;
  perform public.salvar_jornada(v_ana,d,'trabalho',null) from unnest(array[date '2026-12-21',date '2026-12-22',date '2026-12-23',date '2026-12-24']) d;
  begin
    perform public.salvar_jornada(v_ana,date '2026-12-26','trabalho',null);
    raise exception 'Falha: caso 1 aceito';
  exception when check_violation then null; end;
end $$;
reset role;
do $$
declare v_caio uuid;
begin
  select id into v_caio from public.funcionarios where matricula='7003';
  perform set_config('role','authenticated',true);
  perform set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000002',true);
  begin
    perform public.salvar_escala_lote(jsonb_build_array(jsonb_build_object('funcionario_id',v_caio,'data','2027-01-04','situacao','trabalho')),false);
    raise exception 'Falha: gestor publicou em outro setor';
  exception when insufficient_privilege or foreign_key_violation then null; end;
end $$;
select 'Escala por setor (017): importação, publicação e regra semanal OK' as resultado;
rollback;
