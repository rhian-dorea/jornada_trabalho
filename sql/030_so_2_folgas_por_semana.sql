-- 030: o banco confere só a regra de 2 folgas (DSR) em cada semana de segunda a domingo
-- (Portaria MTE 2.041/2026, art. 4º, § 1º), que é a regra da empresa.
--
-- Antes desta migração, o gatilho de lançamentos ainda cobrava o regime compensatório (dias do ciclo × 2 ÷ 7,
-- arredondado para cima) quando:
--   - a config_escala estava com regime_dsr = 'compensatorio' ou 'ciclo'; ou
--   - o funcionário tinha, no ciclo, uma regra 'compensatorio' gravada pela Gerar escala (migração 027).
-- Erro que aparecia ao publicar ou lançar:
--   "Bloqueado: no regime compensatório, o ciclo de 16/12/26 a 15/01/27 precisa de 9 DSR (...)".
--
-- Depois desta migração:
--   1. regime_dsr_em() devolve sempre 'semanal': o gatilho cobra 2 DSR em cada semana de segunda a domingo
--      e nunca o mínimo do ciclo, mesmo com registros antigos em regime_dsr_funcionario (eles ficam guardados,
--      sem efeito);
--   2. a config_escala fica com regime_dsr = 'semanal' e meta_dez_2026 = 'off' (o site já usa só essa regra;
--      o aviso "Banco com outra regra de DSR" some).
-- Não muda lançamentos já gravados. Pode rodar mais de uma vez. Desfazer: sql/030_rollback.sql.
begin;

-- 1. Regra que vale para o funcionário na data: sempre 2 folgas por semana.
--    (Só existe com a migração 027; sem ela, o gatilho lê direto a config_escala, ajustada no passo 2.)
do $$
begin
  if to_regprocedure('public.regime_dsr_em(uuid,date)') is not null then
    execute $f$
      create or replace function public.regime_dsr_em(p_funcionario uuid, p_data date) returns text
      language sql stable security definer set search_path = '' as $b$ select 'semanal'::text $b$
    $f$;
    execute 'revoke execute on function public.regime_dsr_em(uuid, date) from public, anon, authenticated';
    execute $c$comment on function public.regime_dsr_em(uuid, date) is
      '030: sempre semanal (2 DSR em cada semana de segunda a domingo); regime_dsr_funcionario e regime_dsr da config_escala não valem mais.'$c$;
  end if;
end $$;

-- 2. Configuração da empresa: 2 folgas por semana, sem meta de dezembro.
update public.config_escala
   set regras = regras || '{"regime_dsr":"semanal","meta_dez_2026":"off"}'::jsonb
 where id = 1;

commit;
