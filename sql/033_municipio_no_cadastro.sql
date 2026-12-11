-- Aplicar uma vez no SQL Editor, após a 025 (e a 017, que criou a coluna funcionarios.municipio).
-- Cidade (município) no cadastro do funcionário: a tela Funcionários passa a editar a cidade, que antes só entrava
-- pela importação da planilha. A cidade decide o feriado municipal de cada pessoa e o filtro "Cidade" das escalas.
--
-- salvar_funcionario ganha o parâmetro p_municipio (último, opcional):
--   null (não informado) = mantém a cidade atual (chamadas de versões antigas do site continuam iguais);
--   ''                   = sem cidade;
--   texto                = nova cidade (até 80 caracteres, sem espaços nas pontas).
-- O resto da função é o da 019 com o ajuste da 025 (gestor edita também os funcionários do gestor compartilhado).
-- Para desfazer: sql/033_rollback.sql.
begin;

do $$begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'funcionarios' and column_name = 'municipio') then
    raise exception 'Aplique a migração 017 (sql/017_dsr_semanal_regime.sql) antes da 033.';
  end if;
  if to_regprocedure('public.acessa_gestor(uuid)') is null then
    raise exception 'Aplique a migração 025 (sql/025_gestores_compartilhados.sql) antes da 033.';
  end if;
end $$;

drop function if exists public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz);

create or replace function public.salvar_funcionario(
  p_id uuid,p_nome text,p_sexo text,p_cargo text default '',
  p_matricula text default null,p_equipe text default null,p_ativo boolean default true,
  p_versao timestamptz default null,p_municipio text default null
) returns public.funcionarios language plpgsql security definer set search_path = '' as $$
declare v public.funcionarios; v_perfil text := public.meu_perfil(); v_gestor uuid;
  v_define_municipio boolean := p_municipio is not null;
  v_municipio text := nullif(btrim(coalesce(p_municipio,'')),'');
begin
  if v_perfil is null or v_perfil not in ('administrador','geral','gestor') then
    raise exception 'Sem permissão para alterar funcionários' using errcode='42501';
  end if;
  if v_perfil = 'gestor' then
    v_gestor := public.meu_gestor();
    if v_gestor is null then
      raise exception 'Login de gestor sem gestor ligado. Solicite ao administrador.' using errcode='42501';
    end if;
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
  if length(coalesce(v_municipio,'')) > 80 then
    raise exception 'A cidade deve ter até 80 caracteres' using errcode='22023';
  end if;
  if p_id is null then
    insert into public.funcionarios(nome,sexo,cargo,matricula,equipe,municipio,ativo,gestor_id)
      values(btrim(p_nome),p_sexo,btrim(coalesce(p_cargo,'')),nullif(btrim(p_matricula),''),p_equipe,v_municipio,true,v_gestor)
      returning * into v;
  else
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
    select * into v from public.funcionarios f
      where f.id=p_id and case v_perfil
        when 'geral' then true
        when 'gestor' then public.acessa_gestor(f.gestor_id)
        else public.pode_gerir_equipe(f.equipe) end
      for update;
    if not found then raise exception 'Funcionário não encontrado' using errcode='P0002'; end if;
    if p_versao is distinct from v.atualizado_em then
      raise exception 'Conflito: funcionário alterado por outra pessoa. Recarregue os dados.' using errcode='40001';
    end if;
    update public.funcionarios set nome=btrim(p_nome),sexo=p_sexo,cargo=btrim(coalesce(p_cargo,'')),
      matricula=nullif(btrim(p_matricula),''),equipe=p_equipe,ativo=p_ativo,
      municipio=case when v_define_municipio then v_municipio else municipio end
      where id=p_id returning * into v;
  end if;
  return v;
end $$;

revoke execute on function public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz,text) from public, anon;
grant execute on function public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz,text) to authenticated;

commit;
