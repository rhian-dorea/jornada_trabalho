-- 031: no máximo 2 DSR (folgas) em cada semana de segunda a domingo, a partir da semana de 14/12/2026.
-- Regra da empresa: 2 folgas por semana, nem mais nem menos. O mínimo de 2 já era conferido (017/030); esta
-- migração acrescenta o máximo. Feriado não trabalhado e férias não contam como DSR.
--
-- A conferência é feita no FIM da gravação (gatilho adiado, "deferrable initially deferred"): numa publicação em
-- lote, trocar o dia do DSR (um dia vira trabalho e outro vira DSR) funciona em qualquer ordem, e só o resultado
-- final precisa ter no máximo 2 DSR na semana. Lançamentos já gravados não mudam; uma semana que hoje já tem 3 DSR
-- só é recusada quando alguém gravar outro DSR nela.
-- Erro: "Bloqueado: a semana de 28/12/26 a 03/01/27 ficaria com 3 DSR. O máximo é 2 ...".
-- Pode rodar mais de uma vez. Desfazer: sql/031_rollback.sql.
begin;

create or replace function public.validar_maximo_dsr_semana() returns trigger
language plpgsql set search_path = '' as $$
declare v_semana date; v_folgas integer;
begin
  if new.situacao <> 'folga' then return null; end if;
  v_semana := new.data - (extract(isodow from new.data)::integer - 1);
  if v_semana < date '2026-12-14' then return null; end if;
  -- Mesmo bloqueio das outras regras de DSR: serializa a contagem por funcionário.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.funcionario_id::text, 0));
  select count(*) into v_folgas from public.jornadas
   where funcionario_id = new.funcionario_id and situacao = 'folga' and data between v_semana and v_semana + 6;
  if v_folgas > 2 then
    raise exception 'Bloqueado: a semana de % a % ficaria com % DSR. O máximo é 2 em cada semana de segunda a domingo (escala 5×2). Para mudar o dia do DSR, limpe ou troque antes um dos DSR dessa semana.',
      pg_catalog.to_char(v_semana, 'DD/MM/YY'), pg_catalog.to_char(v_semana + 6, 'DD/MM/YY'), v_folgas
      using errcode = '23514';
  end if;
  return null;
end $$;
revoke execute on function public.validar_maximo_dsr_semana() from public, anon, authenticated;

drop trigger if exists validar_maximo_dsr_semana on public.jornadas;
create constraint trigger validar_maximo_dsr_semana
  after insert or update of situacao, data, funcionario_id on public.jornadas
  deferrable initially deferred
  for each row execute function public.validar_maximo_dsr_semana();

commit;
