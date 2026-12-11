-- Desfaz a 030: regime_dsr_em() volta a ler a regra gravada por funcionário e ciclo (027) e, sem registro, a
-- regime_dsr da config_escala.
-- A config_escala NÃO volta sozinha: se quiser outra regra no banco, ajuste regime_dsr e meta_dez_2026 à mão.
begin;

do $$
begin
  if to_regprocedure('public.regime_dsr_em(uuid,date)') is not null then
    execute $f$
      create or replace function public.regime_dsr_em(p_funcionario uuid, p_data date) returns text
      language sql stable security definer set search_path = '' as $b$
        select coalesce(
          (select case r.regime when 'compensatorio' then 'ciclo' else 'semanal' end
             from public.regime_dsr_funcionario r
            where r.funcionario_id = p_funcionario and r.ciclo_inicio = public.inicio_ciclo_dsr(p_data)),
          public.config_escala_valor('regime_dsr'), 'semanal')
      $b$
    $f$;
    execute 'revoke execute on function public.regime_dsr_em(uuid, date) from public, anon, authenticated';
    execute 'comment on function public.regime_dsr_em(uuid, date) is null';
  end if;
end $$;

commit;
