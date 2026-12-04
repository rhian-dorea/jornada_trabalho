-- Reverte a 017 e volta ao comportamento da 013. Não altera funcionários nem jornadas.
-- Use somente se a 017 tiver sido aplicada e precisar ser desfeita.
begin;
drop function if exists public.salvar_escala_lote(jsonb, boolean);
drop function if exists public.importar_funcionarios(jsonb);

create or replace function public.validar_dsr_mensal_trigger() returns trigger
language plpgsql set search_path = '' as $$
declare v_inicio date; v_fim date; v_minimo integer; v_janela date; v_disponiveis integer;
begin
  if new.situacao not in ('trabalho','feriado') then return new; end if;
  if tg_op = 'UPDATE' then
    if old.situacao = new.situacao and old.funcionario_id = new.funcionario_id and old.data = new.data then
      return new;
    end if;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.funcionario_id::text,0));
  select inicio, fim, minimo into strict v_inicio, v_fim, v_minimo
    from public.periodos_dsr(new.data) where new.data between inicio and fim;
  select count(*) into v_disponiveis from pg_catalog.generate_series(0,v_fim-v_inicio) g(n)
    where not public.eh_feriado_nacional(v_inicio+g.n) and not exists(
      select 1 from public.jornadas where funcionario_id=new.funcionario_id
        and data=v_inicio+g.n and situacao in ('trabalho','feriado'));
  if v_disponiveis < v_minimo then
    raise exception 'Bloqueado: são obrigatórias % DSR no período de % a %. Restariam % dias para DSR.',v_minimo,to_char(v_inicio,'DD/MM/YY'),to_char(v_fim,'DD/MM/YY'),v_disponiveis
      using errcode='23514';
  end if;
  if new.situacao='trabalho' then
    for v_janela in select new.data+g.n from pg_catalog.generate_series(-6,0) g(n) loop
      if v_janela+6 >= date '2026-12-16' and
        (select count(*) from public.jornadas where funcionario_id=new.funcionario_id
          and situacao='trabalho' and data between v_janela and v_janela+6)=7 then
        raise exception 'Bloqueado: sete dias consecutivos não são permitidos na escala 5x2.' using errcode='23514';
      end if;
    end loop;
  end if;
  return new;
end $$;

drop function if exists public.eh_feriado_funcionario(uuid, date);
drop function if exists public.eh_feriado_escala(date);
drop function if exists public.config_escala_valor(text);
drop table if exists public.config_escala;
drop function if exists public.config_escala_tocar();
drop function if exists public.feriados_escala_validos(jsonb);
-- A coluna funcionarios.municipio é mantida para não apagar dados; remova manualmente se quiser:
--   alter table public.funcionarios drop column municipio;
alter table public.funcionarios drop constraint if exists funcionario_municipio_valido;
drop function if exists public.normalizar_municipio(text);
revoke execute on function public.validar_dsr_mensal_trigger() from public, anon, authenticated;
commit;
