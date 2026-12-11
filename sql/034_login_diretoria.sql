-- 034: perfil 'diretoria' (login da diretoria). Consulta as escalas de todos os setores e de todos os gestores e
-- extrai as planilhas, sem alterar nada. No site, vê só a página Escalas, sem o filtro de DSR ("Falta ajustar",
-- "Semana sem 2 DSR"...), sem Gerar escala, Padrão, Funcionários e Jornada e sem os botões de lançar.
-- No banco, a diretoria lê como o gerente (020). As funções que gravam (lançar, publicar, cadastrar, férias,
-- jornada, padrão, dias fixos) aceitam só os perfis da lista delas, então recusam a diretoria.
-- Criar o login: sql/admin/criar_login_diretoria.sql. Pode rodar mais de uma vez. Desfazer: sql/034_rollback.sql.
begin;

alter table public.perfis drop constraint if exists perfis_perfil_check;
alter table public.perfis add constraint perfis_perfil_check
  check (perfil in ('administrador','gestor','visualizacao','funcionario','geral','gerente','diretoria'));

-- Leitura de todos os setores: geral, gerente e diretoria.
create or replace function public.pode_ver_equipe(p_equipe text) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'geral' then true
    when 'gerente' then true
    when 'diretoria' then true
    else public.meu_perfil() is not null and exists (
      select 1 from public.perfil_equipes where usuario_id=auth.uid() and equipe=p_equipe
    )
  end
$$;

-- Configuração da empresa: a diretoria recebe a cobertura de todos os setores, como geral, gestor e gerente.
create or replace function public.configuracao_do_setor() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare config jsonb;
begin
  if to_regclass('public.empresas') is null then return null; end if;
  select jsonb_build_object('id',e.id,'nome',e.nome,'logo_url',e.logo_url,
    'cor_primaria',e.cor_primaria,'tema',e.tema,'regras',e.regras,
    'cobertura',case when p.perfil in ('geral','gestor','gerente','diretoria') then e.cobertura
      else jsonb_build_object('geral',e.cobertura->'geral','equipes',
        case when (e.cobertura->'equipes') ? pe.equipe
          then jsonb_build_object(pe.equipe,e.cobertura->'equipes'->pe.equipe)
          else '{}'::jsonb end) end) into config
  from public.perfis p left join public.perfil_equipes pe on pe.usuario_id=p.id
    join public.empresas e on e.id=p.empresa_id
  where p.id=auth.uid() and p.ativo and (p.perfil in ('geral','gestor','gerente','diretoria') or pe.usuario_id is not null)
  limit 1;
  return config;
end $$;

commit;
