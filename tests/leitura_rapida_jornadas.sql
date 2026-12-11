-- Banco de teste com migrações 001–025 (ou mais) e a 029, e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase. Dados fictícios.
-- Confere a migração 029: cada login vê exatamente os mesmos lançamentos que a regra antiga (pode_ver_funcionario
-- em cada linha) mostrava, inclusive funcionário sem gestor, setor sem nenhum login, gestor compartilhado (ativo e
-- inativo), perfil desativado e login sem perfil.
begin;
insert into auth.users(id) select ('60000000-0000-4000-8000-00000000000'||n)::uuid from generate_series(1,8) n;
insert into public.perfis(id,nome,perfil,ativo) values
  ('60000000-0000-4000-8000-000000000001','Admin A','administrador',true),
  ('60000000-0000-4000-8000-000000000002','Geral','geral',true),
  ('60000000-0000-4000-8000-000000000003','Gestor Um','gestor',true),
  ('60000000-0000-4000-8000-000000000004','Gerente','gerente',true),
  ('60000000-0000-4000-8000-000000000005','Visual B','visualizacao',true),
  ('60000000-0000-4000-8000-000000000006','Admin desativado','administrador',false),
  ('60000000-0000-4000-8000-000000000007','Gestor sem vínculo','gestor',true);
insert into public.perfil_equipes values
  ('60000000-0000-4000-8000-000000000001','A',default),
  ('60000000-0000-4000-8000-000000000005','B',default),
  ('60000000-0000-4000-8000-000000000006','A',default);
insert into public.gestores(id,nome,usuario_id,ativo) values
  ('6000000a-0000-4000-8000-000000000001','GESTOR UM','60000000-0000-4000-8000-000000000003',true),
  ('6000000a-0000-4000-8000-000000000002','GESTOR DOIS',null,true),
  ('6000000a-0000-4000-8000-000000000003','GESTOR TRES',null,false),
  ('6000000a-0000-4000-8000-000000000004','GESTOR QUATRO',null,true);
-- Gestor Um vê os do Gestor Dois (ativo) e não os do Gestor Três (inativo), mesmo compartilhado.
insert into public.gestores_compartilhados(gestor_id,ve_gestor_id) values
  ('6000000a-0000-4000-8000-000000000001','6000000a-0000-4000-8000-000000000002'),
  ('6000000a-0000-4000-8000-000000000001','6000000a-0000-4000-8000-000000000003');
insert into public.funcionarios(id,nome,sexo,equipe,matricula,gestor_id) values
  ('6000000f-0000-4000-8000-000000000001','Ana','F','A','2001','6000000a-0000-4000-8000-000000000001'),
  ('6000000f-0000-4000-8000-000000000002','Bia','F','B','2002','6000000a-0000-4000-8000-000000000002'),
  ('6000000f-0000-4000-8000-000000000003','Caio','M','A','2003','6000000a-0000-4000-8000-000000000003'),
  ('6000000f-0000-4000-8000-000000000004','Davi','M','B','2004',null),
  ('6000000f-0000-4000-8000-000000000005','Eva','F','D','2005','6000000a-0000-4000-8000-000000000001'),
  ('6000000f-0000-4000-8000-000000000006','Fabio','M','D','2006',null),
  ('6000000f-0000-4000-8000-000000000007','Gil','M','C','2007','6000000a-0000-4000-8000-000000000004');
-- Lançamentos sem passar pelas regras de escala (só a leitura está em teste).
set local session_replication_role = replica;
insert into public.jornadas(funcionario_id,data,situacao)
  select f.id, d::date, 'trabalho' from public.funcionarios f, generate_series(date '2027-02-01', date '2027-02-03', interval '1 day') d;
set local session_replication_role = origin;

-- A regra de acesso usa a lista de funcionários visíveis, e só quem está logado executa a função.
do $$begin
  if (select pg_get_expr(polqual, polrelid) from pg_policy where polname = 'jornadas_escopo') not like '%funcionarios_visiveis()%' then
    raise exception 'Falha: jornadas_escopo não usa funcionarios_visiveis';
  end if;
  if has_function_privilege('anon', 'public.funcionarios_visiveis()', 'execute') then
    raise exception 'Falha: anon executa funcionarios_visiveis';
  end if;
  if not has_function_privilege('authenticated', 'public.funcionarios_visiveis()', 'execute') then
    raise exception 'Falha: authenticated não executa funcionarios_visiveis';
  end if;
end $$;

-- Para cada login: o que a tabela mostra (regra nova) = o que a regra antiga mostrava = o esperado.
create function pg_temp.confere(p_usuario uuid, p_esperado text) returns void language plpgsql as $$
declare v_antiga text; v_nova text; v_ids uuid[]; v_linhas integer;
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_usuario::text, ''), true);
  select coalesce(string_agg(distinct f.nome, ',' order by f.nome), '') into v_antiga
    from public.jornadas j join public.funcionarios f on f.id = j.funcionario_id
    where public.pode_ver_funcionario(f.equipe, f.gestor_id);
  -- Como o site: lê só a tabela jornadas, logado.
  set local role authenticated;
  select array_agg(distinct j.funcionario_id), count(*) into v_ids, v_linhas from public.jornadas j;
  reset role;
  select coalesce(string_agg(f.nome, ',' order by f.nome), '') into v_nova from public.funcionarios f where f.id = any(v_ids);
  if v_nova is distinct from v_antiga or v_nova is distinct from p_esperado then
    raise exception 'Falha (%): nova=% antiga=% esperado=%', p_usuario, v_nova, v_antiga, p_esperado;
  end if;
  if v_linhas <> 3 * coalesce(cardinality(v_ids), 0) then
    raise exception 'Falha (%): % lançamentos para % funcionários', p_usuario, v_linhas, coalesce(cardinality(v_ids), 0);
  end if;
end $$;
select pg_temp.confere('60000000-0000-4000-8000-000000000001', 'Ana,Caio');
select pg_temp.confere('60000000-0000-4000-8000-000000000002', 'Ana,Bia,Caio,Davi,Eva,Fabio,Gil');
select pg_temp.confere('60000000-0000-4000-8000-000000000003', 'Ana,Bia,Eva');
select pg_temp.confere('60000000-0000-4000-8000-000000000004', 'Ana,Bia,Caio,Davi,Eva,Fabio,Gil');
select pg_temp.confere('60000000-0000-4000-8000-000000000005', 'Bia,Davi');
select pg_temp.confere('60000000-0000-4000-8000-000000000006', '');
select pg_temp.confere('60000000-0000-4000-8000-000000000007', '');
select pg_temp.confere('60000000-0000-4000-8000-000000000008', '');   -- usuário sem perfil
select pg_temp.confere(null, '');                                     -- sem login

-- Gestor Um: 3 funcionários × 3 dias, lidos diretamente na tabela.
set local request.jwt.claim.sub = '60000000-0000-4000-8000-000000000003';
set local role authenticated;
do $$begin
  if (select count(*) from public.jornadas) <> 9 then
    raise exception 'Falha: gestor leu % lançamentos (esperado 9)', (select count(*) from public.jornadas);
  end if;
end $$;
reset role;
rollback;
