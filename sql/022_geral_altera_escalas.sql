-- Aplicar uma vez no SQL Editor, após a 021.
-- O login geral passa a alterar escalas como o administrador, em qualquer setor (o geral não tem setor):
--   * lança Trabalho/Folga/Feriado (salvar_jornada);
--   * publica a escala gerada (salvar_escala_lote);
--   * corrige o histórico já lançado de funcionário desativado.
-- Cadastro, importação, troca de gestor e jornada de horário do geral não mudam (já liberados em 016–021).
-- Administrador continua restrito ao próprio setor; gestor, aos funcionários ligados a ele.
begin;

-- Permissão por funcionário (018): o geral gere qualquer funcionário.
create or replace function public.pode_gerir_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then p_gestor is not null and p_gestor = public.meu_gestor()
    when 'administrador' then public.pode_ver_equipe(p_equipe)
    when 'geral' then true
    else false
  end
$$;

-- Publicação em lote (017/018): inclui o geral na conferência de perfil.
-- A permissão por funcionário já usa pode_gerir_funcionario (018).
do $$
declare v_def text;
  v_antes constant text := $q$if coalesce(public.meu_perfil(),'') not in ('administrador','gestor') then$q$;
  v_depois constant text := $q$if coalesce(public.meu_perfil(),'') not in ('administrador','gestor','geral') then$q$;
begin
  v_def := pg_get_functiondef('public.salvar_escala_lote(jsonb,boolean)'::regprocedure);
  if position('pode_gerir_funcionario' in v_def) = 0 then
    raise exception 'salvar_escala_lote sem a 018; aplique a 018 antes da 022';
  end if;
  if position(v_depois in v_def) = 0 then
    if position(v_antes in v_def) = 0 then
      raise exception 'salvar_escala_lote diferente da versão da 018; revise a 022 antes de aplicar';
    end if;
    execute replace(v_def, v_antes, v_depois);
  end if;
end $$;

-- Lançamento individual (018): o geral também corrige o histórico existente de funcionário desativado.
do $$
declare v_def text;
  v_antes constant text := $q$(public.meu_perfil()<>'administrador' or not v_exists)$q$;
  v_depois constant text := $q$(coalesce(public.meu_perfil(),'') not in ('administrador','geral') or not v_exists)$q$;
begin
  v_def := pg_get_functiondef('public.salvar_jornada(uuid,date,text,timestamptz)'::regprocedure);
  if position('pode_gerir_funcionario' in v_def) = 0 then
    raise exception 'salvar_jornada sem a 018; aplique a 018 antes da 022';
  end if;
  if position(v_depois in v_def) = 0 then
    if position(v_antes in v_def) = 0 then
      raise exception 'salvar_jornada diferente da versão da 018; revise a 022 antes de aplicar';
    end if;
    v_def := replace(v_def, v_antes, v_depois);
    execute replace(v_def, 'somente administrador corrige histórico existente',
      'somente administrador ou login geral corrige histórico existente');
  end if;
end $$;

commit;
