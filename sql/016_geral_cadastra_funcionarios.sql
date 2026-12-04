-- Aplicar uma vez no SQL Editor, após a 015.
-- O login geral passa a cadastrar e editar funcionários de qualquer setor, escolhendo o setor.
-- O administrador continua restrito ao próprio setor. Lançamentos de escala não mudam:
-- o login geral continua sem lançar Trabalho/Folga.
begin;

create or replace function public.salvar_funcionario(
  p_id uuid,p_nome text,p_sexo text,p_cargo text default '',
  p_matricula text default null,p_equipe text default null,p_ativo boolean default true,
  p_versao timestamptz default null
) returns public.funcionarios language plpgsql security definer set search_path = '' as $$
declare v public.funcionarios; v_perfil text := public.meu_perfil();
begin
  if v_perfil is null or v_perfil not in ('administrador','geral') then
    raise exception 'Sem permissão para alterar funcionários' using errcode='42501';
  end if;
  if p_equipe is null and v_perfil = 'administrador' then
    select equipe into p_equipe from public.perfil_equipes where usuario_id=auth.uid();
  end if;
  p_equipe := btrim(p_equipe);
  if p_equipe is null or p_equipe = '' or length(p_equipe) > 80 then
    raise exception 'Informe o setor do funcionário' using errcode='22023';
  end if;
  if v_perfil = 'administrador' and not public.pode_gerir_equipe(p_equipe) then
    raise exception 'Setor fora do seu acesso' using errcode='42501';
  end if;
  if p_nome is null or length(btrim(p_nome)) not between 1 and 60 or
     p_sexo not in ('M','F') or length(coalesce(p_cargo,''))>40 then
    raise exception 'Dados de funcionário inválidos' using errcode='22023';
  end if;
  if p_id is null then
    insert into public.funcionarios(nome,sexo,cargo,matricula,equipe,ativo)
      values(btrim(p_nome),p_sexo,btrim(coalesce(p_cargo,'')),nullif(btrim(p_matricula),''),p_equipe,true)
      returning * into v;
  else
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
    select * into v from public.funcionarios
      where id=p_id and (v_perfil='geral' or public.pode_gerir_equipe(equipe)) for update;
    if not found then raise exception 'Funcionário não encontrado' using errcode='P0002'; end if;
    if p_versao is distinct from v.atualizado_em then
      raise exception 'Conflito: funcionário alterado por outra pessoa. Recarregue os dados.' using errcode='40001';
    end if;
    update public.funcionarios set nome=btrim(p_nome),sexo=p_sexo,cargo=btrim(coalesce(p_cargo,'')),
      matricula=nullif(btrim(p_matricula),''),equipe=p_equipe,ativo=p_ativo
      where id=p_id returning * into v;
  end if;
  return v;
end $$;

commit;
