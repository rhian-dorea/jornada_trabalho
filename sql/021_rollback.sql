-- Reverte a 021 (jornada de horário). APAGA as jornadas cadastradas: exporte antes se precisar delas.
-- Não altera funcionários nem a escala (public.jornadas).
begin;
drop function if exists public.salvar_horario_jornada(uuid[], date, integer, integer, integer, integer);
drop function if exists public.remover_horario_jornada(uuid);
drop table if exists public.horarios_jornada;
drop function if exists public.pode_gerir_horario(text, uuid);
drop function if exists public.hoje_operacao();
drop function if exists public.horario_jornada_erro(integer, integer, integer, integer);
commit;
