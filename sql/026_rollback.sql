-- Reverte a 026 (férias). APAGA as férias cadastradas.
-- Não recria os lançamentos apagados ao gravar férias.
begin;
drop trigger if exists bloquear_jornada_em_ferias on public.jornadas;
drop function if exists public.bloquear_jornada_em_ferias();
drop function if exists public.salvar_ferias(uuid, date, date);
drop function if exists public.remover_ferias(uuid);
drop table if exists public.ferias;
commit;
