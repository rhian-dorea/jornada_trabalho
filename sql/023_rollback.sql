-- Reverte a 023 (padrão de escala). APAGA os padrões cadastrados.
-- Não altera a escala já publicada (public.jornadas).
begin;
drop function if exists public.salvar_padrao_escala(uuid[], text);
drop table if exists public.padroes_escala;
commit;
