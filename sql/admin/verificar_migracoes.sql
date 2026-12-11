-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Quais migrações já estão aplicadas neste banco? (013 a 034) Só lê dados. Cole no SQL Editor e clique em Run.
-- Cada coluna "true" indica migração aplicada. Aplique as que estiverem "false", em ordem.
select
  coalesce((select public.dsr_minimo_mensal(date '2026-12-20') = 7
            where to_regprocedure('public.dsr_minimo_mensal(date)') is not null), false) as "013_dsr_por_periodo",
  to_regprocedure('public.configuracao_do_setor()') is not null                      as "014_acesso_por_setor",
  coalesce((select pg_get_constraintdef(oid) like '%geral%' from pg_constraint
            where conname = 'perfis_perfil_check'), false)                           as "015_login_geral",
  coalesce((select bool_or(prosrc like '%geral%') from pg_proc
            where proname = 'salvar_funcionario'), false)                            as "016_geral_cadastra",
  to_regclass('public.config_escala') is not null                                    as "017_dsr_semanal",
  to_regclass('public.gestores') is not null                                         as "018_gestor_por_matricula",
  coalesce((select bool_or(prosrc like '%meu_gestor%') from pg_proc
            where proname = 'salvar_funcionario'), false)                            as "019_gestor_cadastra",
  coalesce((select pg_get_constraintdef(oid) like '%gerente%' from pg_constraint
            where conname = 'perfis_perfil_check'), false)                           as "020_login_gerente",
  to_regclass('public.horarios_jornada') is not null                                 as "021_horario_jornada",
  coalesce((select bool_or(prosrc like '%''geral''%') from pg_proc
            where proname = 'pode_gerir_funcionario'), false)                        as "022_geral_altera_escalas",
  to_regclass('public.padroes_escala') is not null                                   as "023_padrao_escala",
  coalesce((select pg_get_constraintdef(oid) like '%ciclo%' from pg_constraint
            where conname = 'config_escala_regras_validas'), false)                  as "024_dsr_ciclo",
  to_regclass('public.gestores_compartilhados') is not null                          as "025_gestores_compartilhados",
  to_regclass('public.ferias') is not null                                           as "026_ferias",
  to_regclass('public.regime_dsr_funcionario') is not null                           as "027_regime_dsr_funcionario",
  coalesce((select bool_or(prosrc like '%greatest(v_inicio, date ''2026-12-16'')%') from pg_proc
            where proname = 'validar_dsr_mensal_trigger'), false)                    as "028_ciclo_mes_calendario",
  to_regprocedure('public.funcionarios_visiveis()') is not null                      as "029_leitura_rapida_jornadas",
  -- 030: o banco cobra só 2 folgas por semana (regime_dsr_em sempre 'semanal' e config_escala sem compensatório).
  coalesce((select prosrc not like '%regime_dsr_funcionario%' from pg_proc
            where oid = to_regprocedure('public.regime_dsr_em(uuid,date)')), true)
    and coalesce((select regras->>'regime_dsr' = 'semanal' and regras->>'meta_dez_2026' = 'off'
                     from public.config_escala where id = 1), false)                 as "030_so_2_folgas_por_semana",
  exists(select 1 from pg_trigger where tgname = 'validar_maximo_dsr_semana'
           and tgrelid = 'public.jornadas'::regclass)                               as "031_maximo_2_dsr_semana",
  coalesce(pg_get_functiondef(to_regprocedure('public.validar_dsr_mensal_trigger()'))
             like '%if v_semana >= date ''2026-12-14'' then%', false)                as "032_semana_desde_14_12",
  to_regprocedure('public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz,text)') is not null
                                                                                     as "033_municipio_no_cadastro",
  coalesce((select pg_get_constraintdef(oid) like '%diretoria%' from pg_constraint
            where conname = 'perfis_perfil_check'), false)                           as "034_login_diretoria";
