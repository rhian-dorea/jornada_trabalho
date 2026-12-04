-- Aplicar uma vez no SQL Editor. Vincule contas e funcionários aos setores reais.
begin;
-- Se já existirem contas com vários setores, o índice aborta a transação sem excluir vínculos.
create unique index perfil_um_setor on public.perfil_equipes(usuario_id);
alter table public.funcionarios add constraint funcionario_com_setor
  check (equipe is not null and btrim(equipe) <> '') not valid;

create or replace function public.pode_ver_equipe(p_equipe text) returns boolean
language sql stable security definer set search_path='' as $$
  select public.meu_perfil() is not null and exists (
    select 1 from public.perfil_equipes where usuario_id=auth.uid() and equipe=p_equipe
  )
$$;
create or replace function public.pode_gerir_equipe(p_equipe text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(public.meu_perfil() in ('administrador','gestor'), false)
    and public.pode_ver_equipe(p_equipe)
$$;

-- Rotinas e históricos globais ficam exclusivos da administração do banco.
revoke select on public.auditoria,public.migracoes_locais from authenticated;
revoke execute on function public.importar_csv(jsonb),public.migrar_local(text,jsonb,jsonb)
  from public, anon, authenticated;
do $$begin
  if to_regprocedure('public.salvar_configuracoes(jsonb)') is not null then
    revoke execute on function public.salvar_configuracoes(jsonb) from public, anon, authenticated;
  end if;
  if to_regclass('public.empresas') is not null then
    revoke select on public.empresas from authenticated;
    grant select (id,nome,logo_url,cor_primaria,tema,regras) on public.empresas to authenticated;
  end if;
end$$;

-- A configuração de cobertura pode citar equipes. Retorne somente a do login.
create function public.configuracao_do_setor() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare config jsonb;
begin
  if to_regclass('public.empresas') is null then return null; end if;
  select jsonb_build_object('id',e.id,'nome',e.nome,'logo_url',e.logo_url,
    'cor_primaria',e.cor_primaria,'tema',e.tema,'regras',e.regras,
    'cobertura',jsonb_build_object('geral',e.cobertura->'geral','equipes',
      case when (e.cobertura->'equipes') ? pe.equipe
        then jsonb_build_object(pe.equipe,e.cobertura->'equipes'->pe.equipe)
        else '{}'::jsonb end)) into config
  from public.perfis p join public.perfil_equipes pe on pe.usuario_id=p.id
    join public.empresas e on e.id=p.empresa_id
  where p.id=auth.uid() and p.ativo;
  return config;
end $$;
revoke all on function public.configuracao_do_setor() from public,anon;
grant execute on function public.configuracao_do_setor() to authenticated;

create or replace function public.salvar_funcionario(
  p_id uuid,p_nome text,p_sexo text,p_cargo text default '',
  p_matricula text default null,p_equipe text default null,p_ativo boolean default true,
  p_versao timestamptz default null
) returns public.funcionarios language plpgsql security definer set search_path = '' as $$
declare v public.funcionarios;
begin
  if public.meu_perfil() is distinct from 'administrador' then raise exception 'Sem permissão para alterar funcionários' using errcode='42501'; end if;
  if p_equipe is null then
    select equipe into p_equipe from public.perfil_equipes where usuario_id=auth.uid();
  end if;
  p_equipe := btrim(p_equipe);
  if not public.pode_gerir_equipe(p_equipe) then
    raise exception 'Setor fora do seu acesso' using errcode='42501';
  end if;
  if p_nome is null or length(btrim(p_nome)) not between 1 and 60 or
     p_sexo not in ('M','F') or length(coalesce(p_cargo,''))>40 then
    raise exception 'Dados de funcionário inválidos' using errcode='22023';
  end if;
  if p_id is null then
    insert into public.funcionarios(nome,sexo,cargo,matricula,equipe,ativo)
      values(btrim(p_nome),p_sexo,btrim(coalesce(p_cargo,'')),nullif(btrim(p_matricula),''),nullif(btrim(p_equipe),''),true)
      returning * into v;
  else
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_id::text,0));
    select * into v from public.funcionarios where id=p_id and public.pode_gerir_equipe(equipe) for update;
    if not found then raise exception 'Funcionário não encontrado' using errcode='P0002'; end if;
    if p_versao is distinct from v.atualizado_em then
      raise exception 'Conflito: funcionário alterado por outra pessoa. Recarregue os dados.' using errcode='40001';
    end if;
    update public.funcionarios set nome=btrim(p_nome),sexo=p_sexo,cargo=btrim(coalesce(p_cargo,'')),
      matricula=nullif(btrim(p_matricula),''),equipe=nullif(btrim(p_equipe),''),ativo=p_ativo
      where id=p_id returning * into v;
  end if;
  return v;
end $$;

commit;
