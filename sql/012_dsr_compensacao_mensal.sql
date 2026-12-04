-- Após 011. Distribuição compensatória mensal: não bloqueia o sexto dia na semana.
-- A aplicação do regime compensatório depende de acordo/convenção coletiva.
-- Preserva meta mensal, exclusão de feriados e bloqueio de sete dias consecutivos.
begin;
create or replace function public.validar_dsr_mensal_trigger() returns trigger
language plpgsql set search_path = '' as $$
declare v_inicio date; v_fim date; v_dias integer; v_trabalho integer; v_minimo integer;
  v_semana date; v_janela date; v_disponiveis integer;
begin
  if new.situacao not in ('trabalho','feriado') then return new; end if;
  if tg_op = 'UPDATE' then
    if old.situacao = new.situacao and old.funcionario_id = new.funcionario_id and old.data = new.data then
      return new;
    end if;
  end if;
  -- Mesmo bloqueio das RPCs para serializar a contagem por funcionário.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.funcionario_id::text,0));
  v_inicio := pg_catalog.date_trunc('month',new.data)::date;
  v_fim := (v_inicio + interval '1 month')::date;
  v_dias := v_fim - v_inicio;
  v_minimo := public.dsr_minimo_mensal(new.data);
  select count(*) into v_disponiveis from pg_catalog.generate_series(0,v_dias-1) g(n)
    where not public.eh_feriado_nacional(v_inicio+g.n) and not exists(
      select 1 from public.jornadas where funcionario_id=new.funcionario_id
        and data=v_inicio+g.n and situacao in ('trabalho','feriado'));
  if v_disponiveis < v_minimo then
    raise exception 'Bloqueado: são obrigatórias pelo menos % folgas DSR no mês. Restariam apenas % dias para DSR.',v_minimo,v_disponiveis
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
commit;
