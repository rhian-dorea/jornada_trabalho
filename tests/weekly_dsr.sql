-- Banco descartável preparado por dsr_mensal.sql, sex_rest_rules.sql, legacy_schema_compat.sql
-- e monthly_compensation.sql (schema legado, sem empresas). Nunca executar em produção.
\ir ../sql/013_dsr_proporcional.sql
\ir ../sql/017_dsr_semanal_regime.sql

-- Colunas reais de funcionarios que o fixture mínimo não criou.
alter table public.funcionarios add column if not exists nome text;
alter table public.funcionarios add column if not exists matricula text unique;
alter table public.funcionarios add column if not exists atualizado_em timestamptz default now();
alter table public.funcionarios alter column id set default gen_random_uuid();

do $$
declare v_a uuid:='a0000000-0000-4000-8000-000000000001'; v_b uuid:='b0000000-0000-4000-8000-000000000002';
  v_c uuid:='c0000000-0000-4000-8000-000000000003'; v_d uuid:='d0000000-0000-4000-8000-000000000004';
  v_dia date; v_itens jsonb; v_res jsonb;
begin
  if public.config_escala_valor('regime_dsr')<>'semanal' or public.config_escala_valor('meta_dez_2026')<>'aviso' then
    raise exception 'Falha: configuração padrão deveria ser semanal + meta em aviso';
  end if;
  insert into public.funcionarios(id,equipe,ativo,sexo,cargo) values
    (v_a,'A',true,'M','Instalador'),(v_b,'A',true,'M','Instalador'),
    (v_c,'A',true,'M','Instalador'),(v_d,'A',true,'M','Instalador');

  -- Caso 1 (ilegal): cinco folgas em 16–20/12 e trabalho no Natal todo. Antes era aceito.
  for v_dia in select d from unnest(array[date '2026-12-16',date '2026-12-17',date '2026-12-18',date '2026-12-19',date '2026-12-20']) d loop
    perform public.salvar_jornada(v_a,v_dia,'folga',null);
  end loop;
  for v_dia in select d from unnest(array[date '2026-12-14',date '2026-12-15',date '2026-12-21',date '2026-12-22',date '2026-12-23',date '2026-12-24']) d loop
    perform public.salvar_jornada(v_a,v_dia,'trabalho',null);
  end loop;
  begin
    perform public.salvar_jornada(v_a,date '2026-12-26','trabalho',null);
    raise exception 'Falha: caso 1 aceitou semana 21–27/12 sem DSR';
  exception when check_violation then
    if sqlerrm not like '%art. 4º, § 1º%' then raise exception 'Falha: mensagem semanal sem a fonte: %', sqlerrm; end if;
  end;

  -- Caso 2 (legal): seg–sex com 4 DSR em 16–31/12 e 2/1 + 3/1 na semana seguinte. Antes era bloqueado.
  v_itens := (select jsonb_agg(jsonb_build_object('funcionario_id',v_b,'data',d,'situacao',
      case when d in (date '2026-12-25',date '2027-01-01') then 'feriado'
           when extract(isodow from d) >= 6 then 'folga' else 'trabalho' end))
    from generate_series(date '2026-12-14',date '2027-01-03',interval '1 day') g(t), lateral (select t::date as d) x);
  v_res := public.salvar_escala_lote(v_itens,false);
  if (v_res->>'inseridos')::integer <> 21 then raise exception 'Falha: lote do caso 2 gravou %', v_res; end if;

  -- Meta da empresa obrigatória: o mesmo seg–sex fica bloqueado, com mensagem de política interna.
  update public.config_escala set regras = regras || '{"meta_dez_2026":"obrigatoria"}';
  v_itens := (select jsonb_agg(jsonb_build_object('funcionario_id',v_c,'data',d,'situacao',
      case when d in (date '2026-12-25',date '2027-01-01') then 'feriado'
           when extract(isodow from d) >= 6 then 'folga' else 'trabalho' end))
    from generate_series(date '2026-12-14',date '2027-01-03',interval '1 day') g(t), lateral (select t::date as d) x);
  begin
    perform public.salvar_escala_lote(v_itens,false);
    raise exception 'Falha: meta obrigatória aceitou 4 DSR em 16–31/12';
  exception when check_violation then
    if sqlerrm not like '%meta da empresa%' then raise exception 'Falha: mensagem da meta: %', sqlerrm; end if;
  end;
  -- Com a 5ª folga em 31/12 o lote passa.
  v_itens := (select jsonb_agg(case when e->>'data'='2026-12-31' then jsonb_set(e,'{situacao}','"folga"') else e end)
    from jsonb_array_elements(v_itens) e);
  perform public.salvar_escala_lote(v_itens,false);
  update public.config_escala set regras = regras || '{"meta_dez_2026":"aviso"}';

  -- Seis dias na semana: bloqueado sem ACT, permitido no regime compensatório.
  for v_dia in select date '2027-01-04'+g.n from generate_series(0,4) g(n) loop
    perform public.salvar_jornada(v_d,v_dia,'trabalho',null);
  end loop;
  begin
    perform public.salvar_jornada(v_d,date '2027-01-09','trabalho',null);
    raise exception 'Falha: regime semanal aceitou sexto dia na semana';
  exception when check_violation then null; end;
  update public.config_escala set regras = regras || '{"regime_dsr":"compensatorio"}';
  perform public.salvar_jornada(v_d,date '2027-01-09','trabalho',null);
  begin
    perform public.salvar_jornada(v_d,date '2027-01-10','trabalho',null);
    raise exception 'Falha: compensatório aceitou sete dias seguidos';
  exception when check_violation then null; end;
  update public.config_escala set regras = regras || '{"regime_dsr":"semanal"}';

  -- Troca folga↔trabalho na mesma semana: exige confirmação e grava sem estado intermediário inválido.
  insert into public.funcionarios(id,equipe,ativo,sexo,cargo) values('e0000000-0000-4000-8000-000000000005','A',true,'F','Instaladora');
  v_itens := (select jsonb_agg(jsonb_build_object('funcionario_id','e0000000-0000-4000-8000-000000000005','data',d,
      'situacao',case when d in (date '2027-01-12',date '2027-01-13') then 'folga' else 'trabalho' end))
    from generate_series(date '2027-01-11',date '2027-01-17',interval '1 day') g(t), lateral (select t::date as d) x);
  perform public.salvar_escala_lote(v_itens,false);
  v_itens := (select jsonb_agg(jsonb_build_object('funcionario_id','e0000000-0000-4000-8000-000000000005','data',d,
      'situacao',case when d in (date '2027-01-11',date '2027-01-14') then 'folga' else 'trabalho' end))
    from generate_series(date '2027-01-11',date '2027-01-17',interval '1 day') g(t), lateral (select t::date as d) x);
  begin
    perform public.salvar_escala_lote(v_itens,false);
    raise exception 'Falha: sobrescreveu sem confirmação';
  exception when serialization_failure then null; end;
  v_res := public.salvar_escala_lote(v_itens,true);
  if (v_res->>'alterados')::integer <> 4 then raise exception 'Falha: troca na semana: %', v_res; end if;

  -- Lote inválido é recusado por inteiro.
  begin
    perform public.salvar_escala_lote('[{"funcionario_id":"x","data":"2027-01-01","situacao":"trabalho"}]',false);
    raise exception 'Falha: aceitou lote inválido';
  exception when invalid_parameter_value then null; end;

  -- Feriados da empresa.
  if public.eh_feriado_escala(date '2027-07-02') then raise exception 'Falha: 2/7 sem cadastro'; end if;
  update public.config_escala set feriados = '[{"data":"2027-07-02","nome":"Independência da Bahia"}]';
  if not public.eh_feriado_escala(date '2027-07-02') then raise exception 'Falha: feriado da empresa ignorado'; end if;
  begin
    update public.config_escala set feriados = '[{"data":"02/07/2027","nome":"x"}]';
    raise exception 'Falha: aceitou feriado com data inválida';
  exception when check_violation then null; end;
  begin
    update public.config_escala set regras = regras || '{"regime_dsr":"livre"}';
    raise exception 'Falha: aceitou regime inválido';
  exception when check_violation then null; end;
  if public.config_escala_valor('dia_inicio_ciclo')<>'16' then raise exception 'Falha: ciclo padrão deveria começar no dia 16'; end if;
  begin
    update public.config_escala set regras = regras || '{"dia_inicio_ciclo":31}';
    raise exception 'Falha: aceitou início de ciclo inválido';
  exception when check_violation then null; end;

  -- Feriado municipal: vale só para quem trabalha no município (comparação sem acento/maiúsculas).
  insert into public.funcionarios(id,equipe,ativo,sexo,cargo,municipio) values
    ('f0000000-0000-4000-8000-000000000006','A',true,'M','X','Feira de Santana'),
    ('f0000000-0000-4000-8000-000000000007','A',true,'M','X','ITABUNA');
  update public.config_escala set feriados = feriados || '[{"data":"2027-04-06","nome":"Feriado de Feira","municipio":"FEIRA DE SANTANA"}]';
  if not public.eh_feriado_funcionario('f0000000-0000-4000-8000-000000000006', date '2027-04-06')
     or public.eh_feriado_funcionario('f0000000-0000-4000-8000-000000000007', date '2027-04-06')
     or public.eh_feriado_escala(date '2027-04-06') then
    raise exception 'Falha: feriado municipal aplicado errado';
  end if;
  if not public.eh_feriado_funcionario('f0000000-0000-4000-8000-000000000007', date '2027-07-02') then
    raise exception 'Falha: feriado estadual deveria valer para todos';
  end if;
  -- Semana 05–11/04/2027 com trabalho seg, qua, qui e sex: o sábado bloqueia só quem é de Feira.
  perform public.salvar_jornada(f, d, 'trabalho', null)
    from unnest(array['f0000000-0000-4000-8000-000000000006'::uuid,'f0000000-0000-4000-8000-000000000007'::uuid]) f,
         unnest(array[date '2027-04-05',date '2027-04-07',date '2027-04-08',date '2027-04-09']) d;
  begin
    perform public.salvar_jornada('f0000000-0000-4000-8000-000000000006', date '2027-04-10', 'trabalho', null);
    raise exception 'Falha: feriado municipal contado como dia livre para DSR';
  exception when check_violation then null; end;
  perform public.salvar_jornada('f0000000-0000-4000-8000-000000000007', date '2027-04-10', 'trabalho', null);
  begin
    update public.config_escala set feriados = '[{"data":"2027-04-06","nome":"x","municipio":""}]';
    raise exception 'Falha: aceitou município vazio no feriado';
  exception when check_violation then null; end;

  -- Importação de funcionários: insere, atualiza pela matrícula e recusa sexo ausente.
  v_res := public.importar_funcionarios('[{"nome":"Ana Teste","sexo":"F","cargo":"Instaladora","equipe":"ITB · REDE","matricula":"900","municipio":"ILHEUS"},{"nome":"Bruno Teste","sexo":"M","cargo":"Técnico","equipe":"ITB · REDE"}]');
  if (v_res->>'inseridos')::integer <> 2 then raise exception 'Falha: importação inseriu %', v_res; end if;
  if (select municipio from public.funcionarios where matricula='900') <> 'ILHEUS' then raise exception 'Falha: importação não gravou o município'; end if;
  v_res := public.importar_funcionarios('[{"nome":"Ana Teste","sexo":"F","cargo":"Supervisora","equipe":"PGU · REDE","matricula":"900"}]');
  if (v_res->>'atualizados')::integer <> 1 or (select equipe from public.funcionarios where matricula='900')<>'PGU · REDE' then
    raise exception 'Falha: importação não atualizou pela matrícula';
  end if;
  begin
    perform public.importar_funcionarios('[{"nome":"Sem Sexo","sexo":"","cargo":"X","equipe":"ITB · REDE"}]');
    raise exception 'Falha: importou sem sexo';
  exception when invalid_parameter_value then null; end;
end $$;
select 'Regra semanal sem ACT, meta da empresa, regime compensatório, lote e importação: OK' as resultado;

-- A reversão (017_rollback) volta ao comportamento da 013 (caso 1 deixa de ser bloqueado) e pode ser reaplicada.
\ir ../sql/017_rollback.sql
do $$
begin
  if pg_catalog.to_regclass('public.config_escala') is not null then raise exception 'Falha: rollback manteve config_escala'; end if;
  perform public.salvar_jornada('a0000000-0000-4000-8000-000000000001',date '2026-12-26','trabalho',null);
end $$;
\ir ../sql/017_dsr_semanal_regime.sql
select 'Rollback e reaplicação da 017: OK' as resultado;
