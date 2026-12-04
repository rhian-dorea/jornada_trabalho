-- Banco descartável preparado pelos testes anteriores, inclusive compatibilidade 011.
\ir ../sql/012_dsr_compensacao_mensal.sql
do $$
declare v_id uuid:='12121212-1212-1212-1212-121212121212'; v public.jornadas; v_dia date;
begin
 insert into public.funcionarios(id,equipe,ativo,sexo,cargo) values(v_id,'A',true,'F','Despachante');
 for v_dia in select date '2026-12-14'+g.n from generate_series(0,5) g(n) loop
  perform public.salvar_jornada(v_id,v_dia,'trabalho',null);
 end loop;
 if (select count(*) from public.jornadas where funcionario_id=v_id and situacao='trabalho')<>6 then
  raise exception 'Falha: não gravou os seis dias de trabalho';
 end if;
 begin
  perform public.salvar_jornada(v_id,date '2026-12-20','trabalho',null);
  raise exception 'Falha: permitiu sete dias consecutivos';
 exception when check_violation then null; end;
 select * into v from public.jornadas where funcionario_id=v_id and data=date '2026-12-17';
 perform public.salvar_jornada(v_id,date '2026-12-17','folga',v.atualizado_em);
 perform public.salvar_jornada(v_id,date '2026-12-20','trabalho',null);
 -- Seis trabalhos na mesma semana, interrompidos por uma folga: permitido.
 if (select count(*) from public.jornadas where funcionario_id=v_id and situacao='trabalho')<>6 then
  raise exception 'Falha: persistiu bloqueio de cinco dias por semana';
 end if;
 if public.dsr_minimo_mensal(date '2026-12-20')<>9 then raise exception 'Falha: perdeu meta mensal'; end if;
 if not public.eh_feriado_nacional(date '2026-12-25') then raise exception 'Falha: perdeu feriados'; end if;
end $$;
select 'Sexto permitido, sétimo bloqueado e compensação mensal preservada: OK' as resultado;
