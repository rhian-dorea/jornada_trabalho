-- Aplicar uma vez no SQL Editor, após a 018 (a 019 é opcional).
-- Perfil 'gerente': consulta funcionários, escalas e análise de todos os setores e de todos os gestores,
-- sem alterar nada. No site, filtra a página de escalas por um ou mais gestores.
-- Não lança escala (pode_gerir_funcionario continua só para gestor e administrador), não cadastra
-- funcionários, não troca gestor e não importa planilha: essas funções recusam o perfil gerente.
begin;

do $$begin
  if to_regprocedure('public.meu_gestor()') is null then
    raise exception 'Aplique a 018 antes da 020';
  end if;
end $$;

alter table public.perfis drop constraint if exists perfis_perfil_check;
alter table public.perfis add constraint perfis_perfil_check
  check (perfil in ('administrador','gestor','visualizacao','funcionario','geral','gerente'));

-- Leitura de todos os setores: geral e gerente.
create or replace function public.pode_ver_equipe(p_equipe text) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'geral' then true
    when 'gerente' then true
    else public.meu_perfil() is not null and exists (
      select 1 from public.perfil_equipes where usuario_id=auth.uid() and equipe=p_equipe
    )
  end
$$;

-- Configuração da empresa: gerente recebe a cobertura de todos os setores, como geral e gestor.
create or replace function public.configuracao_do_setor() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare config jsonb;
begin
  if to_regclass('public.empresas') is null then return null; end if;
  select jsonb_build_object('id',e.id,'nome',e.nome,'logo_url',e.logo_url,
    'cor_primaria',e.cor_primaria,'tema',e.tema,'regras',e.regras,
    'cobertura',case when p.perfil in ('geral','gestor','gerente') then e.cobertura
      else jsonb_build_object('geral',e.cobertura->'geral','equipes',
        case when (e.cobertura->'equipes') ? pe.equipe
          then jsonb_build_object(pe.equipe,e.cobertura->'equipes'->pe.equipe)
          else '{}'::jsonb end) end) into config
  from public.perfis p left join public.perfil_equipes pe on pe.usuario_id=p.id
    join public.empresas e on e.id=p.empresa_id
  where p.id=auth.uid() and p.ativo and (p.perfil in ('geral','gestor','gerente') or pe.usuario_id is not null)
  limit 1;
  return config;
end $$;

commit;
