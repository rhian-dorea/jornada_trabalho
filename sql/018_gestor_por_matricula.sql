-- Aplicar uma vez no SQL Editor, após a 017.
-- Liga cada funcionário a um gestor (pela matrícula, na importação) e o gestor a um login.
-- O perfil 'gestor' passa a ver e alterar SOMENTE os funcionários ligados a ele, em qualquer setor.
-- Administrador continua restrito ao próprio setor; geral continua vendo todos; funcionário
-- (consulta) continua vendo o próprio setor.
begin;

create table public.gestores (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 1 and 120),
  usuario_id uuid unique references public.perfis(id) on delete set null,
  ativo boolean not null default true,
  criado_em timestamptz not null default now()
);
create unique index gestores_nome_unico on public.gestores (upper(btrim(nome)));
create trigger auditar_gestores after insert or update or delete on public.gestores
for each row execute function public.auditar_alteracao();

alter table public.funcionarios add column gestor_id uuid references public.gestores(id) on delete set null;
create index funcionarios_gestor_idx on public.funcionarios (gestor_id);

-- Nome e situação dos gestores são visíveis a quem está logado; o login vinculado, não.
alter table public.gestores enable row level security;
revoke all on public.gestores from public, anon, authenticated;
grant select (id, nome, ativo) on public.gestores to authenticated;
create policy gestores_ler on public.gestores for select to authenticated using (public.meu_perfil() is not null);

-- Gestor do login atual (null quando o login não é gestor ou não está vinculado/ativo).
create function public.meu_gestor() returns uuid
language sql stable security definer set search_path='' as $$
  select g.id from public.gestores g
  where g.usuario_id = auth.uid() and g.ativo and public.meu_perfil() = 'gestor'
$$;

create function public.pode_ver_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then p_gestor is not null and p_gestor = public.meu_gestor()
    else public.pode_ver_equipe(p_equipe)
  end
$$;

create function public.pode_gerir_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then p_gestor is not null and p_gestor = public.meu_gestor()
    when 'administrador' then public.pode_ver_equipe(p_equipe)
    else false
  end
$$;

-- O vínculo por setor deixa de valer para gestor: só administrador gere pelo setor.
create or replace function public.pode_gerir_equipe(p_equipe text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(public.meu_perfil() = 'administrador', false) and public.pode_ver_equipe(p_equipe)
$$;

revoke execute on function public.meu_gestor(), public.pode_ver_funcionario(text,uuid),
  public.pode_gerir_funcionario(text,uuid) from public, anon;
grant execute on function public.meu_gestor(), public.pode_ver_funcionario(text,uuid),
  public.pode_gerir_funcionario(text,uuid) to authenticated;

drop policy funcionarios_escopo on public.funcionarios;
create policy funcionarios_escopo on public.funcionarios for select to authenticated
  using (public.pode_ver_funcionario(equipe, gestor_id));
drop policy jornadas_escopo on public.jornadas;
create policy jornadas_escopo on public.jornadas for select to authenticated
  using (exists(select 1 from public.funcionarios f where f.id = funcionario_id
    and public.pode_ver_funcionario(f.equipe, f.gestor_id)));

-- Lançamento individual: mesma rotina da 008, com a permissão por funcionário.
create or replace function public.salvar_jornada(
  p_funcionario uuid,p_data date,p_situacao text,p_versao timestamptz default null
) returns public.jornadas language plpgsql security definer set search_path = '' as $$
declare v public.jornadas; v_equipe text; v_gestor uuid; v_ativo boolean; v_exists boolean;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode='42501'; end if;
  if p_data is null or (p_situacao is not null and p_situacao not in ('trabalho','folga','feriado')) then
    raise exception 'Jornada inválida' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_funcionario::text,0));
  select equipe,gestor_id,ativo into v_equipe,v_gestor,v_ativo from public.funcionarios where id=p_funcionario;
  if not found then raise exception 'Funcionário inexistente' using errcode='23503'; end if;
  if not public.pode_gerir_funcionario(v_equipe,v_gestor) then
    raise exception 'Sem permissão para este funcionário' using errcode='42501';
  end if;
  select * into v from public.jornadas where funcionario_id=p_funcionario and data=p_data for update;
  v_exists:=found;
  if not v_ativo and (public.meu_perfil()<>'administrador' or not v_exists) then
    raise exception 'Funcionário desativado; somente administrador corrige histórico existente' using errcode='42501';
  end if;
  if v_exists then
    if p_versao is distinct from v.atualizado_em then
      raise exception 'Conflito: jornada alterada por outra pessoa. Recarregue os dados.' using errcode='40001';
    end if;
    if p_situacao is null then
      delete from public.jornadas where id=v.id;
      return null;
    end if;
    if v.situacao=p_situacao then return v; end if;
    update public.jornadas set situacao=p_situacao,atualizado_por=auth.uid()
      where id=v.id returning * into v;
  else
    if p_versao is not null then raise exception 'Conflito: jornada removida por outra pessoa' using errcode='40001'; end if;
    if p_situacao is null then return null; end if;
    insert into public.jornadas(funcionario_id,data,situacao,criado_por,atualizado_por)
      values(p_funcionario,p_data,p_situacao,auth.uid(),auth.uid()) returning * into v;
  end if;
  return v;
end $$;

-- Publicação em lote (017): troca apenas a conferência de permissão de cada funcionário.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.salvar_escala_lote(jsonb,boolean)'::regprocedure);
  if position('select equipe, ativo into v_item from public.funcionarios where id = v_func.id;' in v_def) = 0
     or position('if not public.pode_gerir_equipe(v_item.equipe) then' in v_def) = 0 then
    raise exception 'salvar_escala_lote diferente da versão da 017; revise a 018 antes de aplicar';
  end if;
  v_def := replace(v_def, 'select equipe, ativo into v_item from public.funcionarios where id = v_func.id;',
    'select equipe, gestor_id, ativo into v_item from public.funcionarios where id = v_func.id;');
  v_def := replace(v_def, 'if not public.pode_gerir_equipe(v_item.equipe) then',
    'if not public.pode_gerir_funcionario(v_item.equipe, v_item.gestor_id) then');
  execute v_def;
end $$;

-- Define ou retira o gestor de um funcionário. Administrador: funcionários do próprio setor.
-- Geral: qualquer funcionário. Gestor não troca o gestor de ninguém.
create function public.definir_gestor(p_funcionario uuid, p_gestor uuid) returns public.funcionarios
language plpgsql security definer set search_path = '' as $$
declare v public.funcionarios; v_perfil text := public.meu_perfil();
begin
  if v_perfil is null or v_perfil not in ('administrador','geral') then
    raise exception 'Sem permissão para definir gestor' using errcode='42501';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_funcionario::text,0));
  select * into v from public.funcionarios where id = p_funcionario for update;
  if not found then raise exception 'Funcionário não encontrado' using errcode='P0002'; end if;
  if v_perfil = 'administrador' and not public.pode_gerir_equipe(v.equipe) then
    raise exception 'Setor fora do seu acesso' using errcode='42501';
  end if;
  if p_gestor is not null and not exists(select 1 from public.gestores where id = p_gestor and ativo) then
    raise exception 'Gestor inexistente ou inativo' using errcode='22023';
  end if;
  if v.gestor_id is distinct from p_gestor then
    update public.funcionarios set gestor_id = p_gestor where id = p_funcionario returning * into v;
  end if;
  return v;
end $$;
revoke execute on function public.definir_gestor(uuid,uuid) from public, anon;
grant execute on function public.definir_gestor(uuid,uuid) to authenticated;

-- Configuração da empresa: gestor recebe a cobertura de todos os setores, como o login geral.
create or replace function public.configuracao_do_setor() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare config jsonb;
begin
  if to_regclass('public.empresas') is null then return null; end if;
  select jsonb_build_object('id',e.id,'nome',e.nome,'logo_url',e.logo_url,
    'cor_primaria',e.cor_primaria,'tema',e.tema,'regras',e.regras,
    'cobertura',case when p.perfil in ('geral','gestor') then e.cobertura
      else jsonb_build_object('geral',e.cobertura->'geral','equipes',
        case when (e.cobertura->'equipes') ? pe.equipe
          then jsonb_build_object(pe.equipe,e.cobertura->'equipes'->pe.equipe)
          else '{}'::jsonb end) end) into config
  from public.perfis p left join public.perfil_equipes pe on pe.usuario_id=p.id
    join public.empresas e on e.id=p.empresa_id
  where p.id=auth.uid() and p.ativo and (p.perfil in ('geral','gestor') or pe.usuario_id is not null)
  limit 1;
  return config;
end $$;

commit;
