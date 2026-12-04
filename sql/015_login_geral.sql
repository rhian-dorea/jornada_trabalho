-- Aplicar uma vez no SQL Editor, após a 014.
-- Perfil 'geral': consulta funcionários e escalas de todos os setores, sem alterar nada.
-- Não usa perfil_equipes. Cadastro e alteração continuam restritos a administrador e gestor do setor.
begin;

alter table public.perfis drop constraint if exists perfis_perfil_check;
alter table public.perfis add constraint perfis_perfil_check
  check (perfil in ('administrador','gestor','visualizacao','funcionario','geral'));

create or replace function public.pode_ver_equipe(p_equipe text) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'geral' then true
    else public.meu_perfil() is not null and exists (
      select 1 from public.perfil_equipes where usuario_id=auth.uid() and equipe=p_equipe
    )
  end
$$;
-- pode_gerir_equipe (014) exige administrador ou gestor: o perfil geral continua sem edição.

-- O login geral recebe a cobertura de todos os setores; os demais, somente a do próprio setor.
create or replace function public.configuracao_do_setor() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare config jsonb;
begin
  if to_regclass('public.empresas') is null then return null; end if;
  select jsonb_build_object('id',e.id,'nome',e.nome,'logo_url',e.logo_url,
    'cor_primaria',e.cor_primaria,'tema',e.tema,'regras',e.regras,
    'cobertura',case when p.perfil='geral' then e.cobertura
      else jsonb_build_object('geral',e.cobertura->'geral','equipes',
        case when (e.cobertura->'equipes') ? pe.equipe
          then jsonb_build_object(pe.equipe,e.cobertura->'equipes'->pe.equipe)
          else '{}'::jsonb end) end) into config
  from public.perfis p left join public.perfil_equipes pe on pe.usuario_id=p.id
    join public.empresas e on e.id=p.empresa_id
  where p.id=auth.uid() and p.ativo and (p.perfil='geral' or pe.usuario_id is not null);
  return config;
end $$;

commit;
