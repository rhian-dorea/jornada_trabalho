-- Reverte a 022: o login geral volta a não lançar nem publicar escala (comportamento da 018–021).
-- Não apaga lançamentos já feitos pelo geral.
begin;

create or replace function public.pode_gerir_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then p_gestor is not null and p_gestor = public.meu_gestor()
    when 'administrador' then public.pode_ver_equipe(p_equipe)
    else false
  end
$$;

do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.salvar_escala_lote(jsonb,boolean)'::regprocedure);
  execute replace(v_def,
    $q$if coalesce(public.meu_perfil(),'') not in ('administrador','gestor','geral') then$q$,
    $q$if coalesce(public.meu_perfil(),'') not in ('administrador','gestor') then$q$);
  v_def := pg_get_functiondef('public.salvar_jornada(uuid,date,text,timestamptz)'::regprocedure);
  v_def := replace(v_def,
    $q$coalesce(public.meu_perfil(),'') not in ('administrador','geral') or not v_exists$q$,
    $q$public.meu_perfil()<>'administrador' or not v_exists$q$);
  execute replace(v_def,
    'somente administrador ou login geral corrige histórico existente',
    'somente administrador corrige histórico existente');
end $$;

commit;
