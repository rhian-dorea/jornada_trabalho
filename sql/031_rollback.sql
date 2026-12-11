-- Desfaz a 031: volta a não haver máximo de DSR por semana no banco (o mínimo de 2 continua).
begin;
drop trigger if exists validar_maximo_dsr_semana on public.jornadas;
drop function if exists public.validar_maximo_dsr_semana();
commit;
