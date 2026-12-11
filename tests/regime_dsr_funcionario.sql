-- Banco de teste com migrações 001–027 e auth.uid() lendo request.jwt.claim.sub.
-- A fixture de auth.users contém apenas id. Não executar no projeto Supabase.
-- Confere a migração 027: regra de DSR por funcionário e ciclo (2 folgas por semana ou regime compensatório),
-- gravada por definir_regime_dsr e usada pelo gatilho; sem registro vale a config_escala. Permissões por perfil.
-- Vale para o banco ANTES da 030: com a 030 o gatilho usa sempre 2 folgas por semana (tests/so_2_folgas_semana.sql).
begin;
insert into auth.users(id) values
  ('94000000-0000-4000-8000-000000000001'), ('94000000-0000-4000-8000-000000000002'),
  ('94000000-0000-4000-8000-000000000003'), ('94000000-0000-4000-8000-000000000004');
insert into public.perfis(id,nome,perfil) values
  ('94000000-0000-4000-8000-000000000001','Geral','geral'),
  ('94000000-0000-4000-8000-000000000002','Admin A','administrador'),
  ('94000000-0000-4000-8000-000000000003','Gerente','gerente'),
  ('94000000-0000-4000-8000-000000000004','Consulta A','funcionario');
insert into public.perfil_equipes values
  ('94000000-0000-4000-8000-000000000002','A',default),
  ('94000000-0000-4000-8000-000000000004','A',default);
insert into public.funcionarios(id,nome,sexo,equipe,matricula,ativo) values
  ('9400000f-0000-4000-8000-000000000001','Davi','M','A','4001',true),
  ('9400000f-0000-4000-8000-000000000002','Bia','F','B','4002',true),
  ('9400000f-0000-4000-8000-000000000003','Caio','M','A','4003',true);
-- Regra da empresa: 2 folgas por semana (sem registro do funcionário, é a que vale).
update public.config_escala set regras = regras || '{"regime_dsr":"semanal"}' where id = 1;

-- Funções auxiliares: ciclo da data e regra que vale (vocabulário do gatilho: semanal | ciclo).
do $$
begin
  if public.inicio_ciclo_dsr(date '2027-01-15') <> date '2026-12-16' or public.inicio_ciclo_dsr(date '2027-01-16') <> date '2027-01-16'
     or public.inicio_ciclo_dsr(date '2027-03-01') <> date '2027-02-16' then
    raise exception 'Falha: início do ciclo';
  end if;
  if public.regime_dsr_em('9400000f-0000-4000-8000-000000000001', date '2027-01-20') <> 'semanal' then
    raise exception 'Falha: sem registro, a regra deveria ser a da config_escala';
  end if;
end $$;

set local role authenticated;

-- Geral, Caio sem registro (config semanal): 5 dias de trabalho na semana 22–28/02/2027; o sábado bloqueia.
set local request.jwt.claim.sub='94000000-0000-4000-8000-000000000001';
do $$
declare n integer;
begin
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9400000f-0000-4000-8000-000000000003',
    'data', d::date, 'situacao','trabalho')) from generate_series(date '2027-02-22', date '2027-02-26', interval '1 day') d), false);
  begin
    perform public.salvar_jornada('9400000f-0000-4000-8000-000000000003', date '2027-02-27', 'trabalho', null);
    raise exception 'Falha: semana com 1 DSR aceita na regra de 2 folgas por semana';
  exception when check_violation then
    if sqlerrm not like '%precisa de 2 DSR%' then raise; end if;
  end;
  -- As funções internas não ficam expostas.
  begin
    perform public.regime_dsr_em('9400000f-0000-4000-8000-000000000003', date '2027-02-27');
    raise exception 'Falha: regime_dsr_em executável pelo site';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.regime_dsr_funcionario(funcionario_id,ciclo_inicio,regime)
      values ('9400000f-0000-4000-8000-000000000003', date '2027-02-16', 'compensatorio');
    raise exception 'Falha: insert direto aceito';
  exception when insufficient_privilege then null; end;

  -- Regime compensatório para Caio no ciclo 16/02–15/03/2027: a semana pode ficar com 1 DSR.
  n := public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000003']::uuid[], date '2027-02-16', 'compensatorio');
  if n <> 1 then raise exception 'Falha: definir_regime_dsr gravou %', n; end if;
  perform public.salvar_jornada('9400000f-0000-4000-8000-000000000003', date '2027-02-27', 'trabalho', null);
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9400000f-0000-4000-8000-000000000003',
    'data', d::date, 'situacao','trabalho')) from generate_series(date '2027-03-01', date '2027-03-05', interval '1 day') d), false);
  if (select regime from public.regime_dsr_funcionario where funcionario_id = '9400000f-0000-4000-8000-000000000003') <> 'compensatorio'
     or (select atualizado_por from public.regime_dsr_funcionario where funcionario_id = '9400000f-0000-4000-8000-000000000003')
        <> '94000000-0000-4000-8000-000000000001' then
    raise exception 'Falha: registro da regra';
  end if;

  -- De volta a 2 folgas por semana: o que já está gravado fica; o novo lançamento segue a regra semanal.
  n := public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000003']::uuid[], date '2027-02-16', 'semanal');
  if (select count(*) from public.regime_dsr_funcionario) <> 1 then raise exception 'Falha: upsert duplicou o registro'; end if;
  if (select count(*) from public.jornadas where funcionario_id = '9400000f-0000-4000-8000-000000000003') <> 11 then
    raise exception 'Falha: trocar a regra mexeu na escala gravada';
  end if;
  begin
    perform public.salvar_jornada('9400000f-0000-4000-8000-000000000003', date '2027-03-06', 'trabalho', null);
    raise exception 'Falha: regra semanal gravada não foi aplicada';
  exception when check_violation then
    if sqlerrm not like '%precisa de 2 DSR%' then raise; end if;
  end;
end $$;

-- Regime compensatório no ciclo de 31 dias (16/01–15/02/2027): 9 DSR em quaisquer dias.
-- Trabalho 6 dias e 1 vazio, em sequência: 22 dias de trabalho cabem (restam 9); o 23º bloqueia.
-- A semana 18–24/01 fica com 1 DSR (22/01), o que este regime permite. (Davi é homem: domingos seguidos só avisam.)
do $$
declare v_dia date; v_ok integer := 6; v_bloqueio text;
begin
  perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000001']::uuid[], date '2027-01-16', 'compensatorio');
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9400000f-0000-4000-8000-000000000001',
    'data', d::date, 'situacao','trabalho')) from generate_series(date '2027-01-16', date '2027-01-21', interval '1 day') d), false);
  -- Sete dias seguidos continuam proibidos (o ciclo ainda tem folga de sobra).
  begin
    perform public.salvar_jornada('9400000f-0000-4000-8000-000000000001', date '2027-01-22', 'trabalho', null);
    raise exception 'Falha: sete dias seguidos aceitos';
  exception when check_violation then
    if sqlerrm not like '%sete dias consecutivos%' then raise; end if;
  end;
  for v_dia in select date '2027-01-16' + g.n from generate_series(7, 30) g(n) where g.n % 7 <> 6 loop
    begin
      perform public.salvar_jornada('9400000f-0000-4000-8000-000000000001', v_dia, 'trabalho', null);
      v_ok := v_ok + 1;
    exception when check_violation then
      v_bloqueio := sqlerrm; exit;
    end;
  end loop;
  if v_ok <> 22 then raise exception 'Falha: regime compensatório aceitou % dias de trabalho (esperado 22)', v_ok; end if;
  if v_bloqueio not like '%regime compensatório%precisa de 9 DSR%arredondado para cima%' then
    raise exception 'Falha: mensagem do ciclo: %', v_bloqueio;
  end if;
  -- O registro vale só para aquele ciclo: no ciclo seguinte, sem registro, vale a regra semanal da empresa.
  perform public.salvar_escala_lote((select jsonb_agg(jsonb_build_object('funcionario_id','9400000f-0000-4000-8000-000000000001',
    'data', d::date, 'situacao','trabalho')) from generate_series(date '2027-02-22', date '2027-02-26', interval '1 day') d), false);
  begin
    perform public.salvar_jornada('9400000f-0000-4000-8000-000000000001', date '2027-02-27', 'trabalho', null);
    raise exception 'Falha: regra do ciclo anterior aplicada ao ciclo seguinte';
  exception when check_violation then
    if sqlerrm not like '%precisa de 2 DSR%' then raise; end if;
  end;
end $$;

-- Validações da função.
do $$
begin
  begin perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000002']::uuid[], date '2027-01-16', 'ciclo');
    raise exception 'Falha: regra inválida aceita'; exception when invalid_parameter_value then null; end;
  begin perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000002']::uuid[], date '2027-01-17', 'semanal');
    raise exception 'Falha: data que não é início de ciclo aceita'; exception when invalid_parameter_value then null; end;
  begin perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000002']::uuid[], date '2026-11-16', 'semanal');
    raise exception 'Falha: ciclo antes de 16/12/2026 aceito'; exception when invalid_parameter_value then null; end;
  begin perform public.definir_regime_dsr(array[]::uuid[], date '2027-01-16', 'semanal');
    raise exception 'Falha: lista vazia aceita'; exception when invalid_parameter_value then null; end;
  begin perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-0000000000ff']::uuid[], date '2027-01-16', 'semanal');
    raise exception 'Falha: funcionário inexistente aceito'; exception when foreign_key_violation then null; end;
  -- Geral grava em qualquer setor.
  perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000002']::uuid[], date '2026-12-16', 'compensatorio');
end $$;

-- Administrador do setor A: grava no próprio setor; não grava nem vê o setor B.
set local request.jwt.claim.sub='94000000-0000-4000-8000-000000000002';
do $$
begin
  perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000001']::uuid[], date '2027-03-16', 'semanal');
  begin
    perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000001','9400000f-0000-4000-8000-000000000002']::uuid[],
      date '2027-03-16', 'semanal');
    raise exception 'Falha: administrador gravou em outro setor';
  exception when insufficient_privilege then null; end;
  if exists(select 1 from public.regime_dsr_funcionario where funcionario_id = '9400000f-0000-4000-8000-000000000002') then
    raise exception 'Falha: administrador vê a regra de outro setor';
  end if;
  if not exists(select 1 from public.regime_dsr_funcionario where funcionario_id = '9400000f-0000-4000-8000-000000000001'
                and ciclo_inicio = date '2027-03-16') then
    raise exception 'Falha: administrador não vê a regra do próprio setor';
  end if;
end $$;

-- Gerente e funcionário (consulta) não gravam; sem sessão também não.
set local request.jwt.claim.sub='94000000-0000-4000-8000-000000000003';
do $$
begin
  perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000001']::uuid[], date '2027-01-16', 'semanal');
  raise exception 'Falha: gerente gravou a regra';
exception when insufficient_privilege then null; end $$;
set local request.jwt.claim.sub='94000000-0000-4000-8000-000000000004';
do $$
begin
  perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000001']::uuid[], date '2027-01-16', 'semanal');
  raise exception 'Falha: funcionário gravou a regra';
exception when insufficient_privilege then null; end $$;
set local request.jwt.claim.sub='';
do $$
begin
  perform public.definir_regime_dsr(array['9400000f-0000-4000-8000-000000000001']::uuid[], date '2027-01-16', 'semanal');
  raise exception 'Falha: gravou sem sessão';
exception when insufficient_privilege then null; end $$;

-- Empresa no regime por ciclo (024): quem tem "2 folgas por semana" gravado segue a regra semanal.
reset role;
update public.config_escala set regras = regras || '{"regime_dsr":"ciclo"}' where id = 1;
do $$
begin
  if public.regime_dsr_em('9400000f-0000-4000-8000-000000000003', date '2027-03-01') <> 'semanal'
     or public.regime_dsr_em('9400000f-0000-4000-8000-000000000001', date '2027-01-20') <> 'ciclo'
     or public.regime_dsr_em('9400000f-0000-4000-8000-000000000001', date '2027-02-20') <> 'ciclo' then
    raise exception 'Falha: registro do funcionário x regra da empresa';
  end if;
end $$;
set local role authenticated;
set local request.jwt.claim.sub='94000000-0000-4000-8000-000000000001';
do $$
begin
  perform public.salvar_jornada('9400000f-0000-4000-8000-000000000003', date '2027-03-06', 'trabalho', null);
  raise exception 'Falha: regra semanal gravada perdeu para a da empresa';
exception when check_violation then
  if sqlerrm not like '%precisa de 2 DSR%' then raise; end if;
end $$;
select 'Regra de DSR por funcionário (027) OK' as resultado;
rollback;
