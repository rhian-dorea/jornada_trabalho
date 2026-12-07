-- Reverte a 025: cada gestor volta a ver e alterar só os funcionários ligados a ele (como na 022).
-- Apaga os compartilhamentos cadastrados. Não mexe em funcionários nem na escala.
begin;

create or replace function public.pode_ver_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then p_gestor is not null and p_gestor = public.meu_gestor()
    else public.pode_ver_equipe(p_equipe)
  end
$$;

create or replace function public.pode_gerir_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then p_gestor is not null and p_gestor = public.meu_gestor()
    when 'administrador' then public.pode_ver_equipe(p_equipe)
    when 'geral' then true
    else false
  end
$$;

do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz)'::regprocedure);
  execute replace(v_def, $q$when 'gestor' then public.acessa_gestor(f.gestor_id)$q$,
                         $q$when 'gestor' then f.gestor_id = v_gestor$q$);
end $$;

drop function public.acessa_gestor(uuid);
drop table public.gestores_compartilhados;

commit;
