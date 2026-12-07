-- Aplicar uma vez no SQL Editor, após a 022.
-- Gestores que dividem a mesma equipe: o login de um gestor passa a ver e alterar também os
-- funcionários ligados a outro gestor, quando houver a linha (gestor, ve_gestor) em
-- public.gestores_compartilhados. Para dois gestores verem os mesmos funcionários, grave as duas
-- direções (sql/admin/compartilhar_gestores.sql faz isso).
-- Vale para tudo o que o gestor já faz com a própria equipe: ver, lançar e publicar escala,
-- editar o cadastro, jornada de horário e padrão. Quem o gestor cadastra continua ligado a ele.
-- Administrador, geral, gerente e funcionário não mudam. Para desfazer: sql/025_rollback.sql.
begin;

do $$begin
  if to_regprocedure('public.meu_gestor()') is null then
    raise exception 'Aplique a 018 antes da 025';
  end if;
  if position($q$when 'geral' then true$q$ in
      pg_get_functiondef('public.pode_gerir_funcionario(text,uuid)'::regprocedure)) = 0 then
    raise exception 'Aplique a 022 antes da 025';
  end if;
end $$;

create table public.gestores_compartilhados (
  id uuid primary key default gen_random_uuid(),   -- a auditoria (001) exige um id
  gestor_id uuid not null references public.gestores(id) on delete cascade,
  ve_gestor_id uuid not null references public.gestores(id) on delete cascade,
  criado_em timestamptz not null default now(),
  unique (gestor_id, ve_gestor_id),
  check (gestor_id <> ve_gestor_id)
);
create trigger auditar_gestores_compartilhados after insert or update or delete on public.gestores_compartilhados
for each row execute function public.auditar_alteracao();
-- Só o SQL Editor grava; o site não lê a tabela (a permissão é conferida nas funções abaixo).
alter table public.gestores_compartilhados enable row level security;
revoke all on public.gestores_compartilhados from public, anon, authenticated;

-- O login atual (gestor) acessa os funcionários ligados a p_gestor? O próprio gestor ou um
-- gestor ativo compartilhado com ele.
create function public.acessa_gestor(p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select p_gestor is not null and public.meu_gestor() is not null and (
    p_gestor = public.meu_gestor()
    or exists (select 1 from public.gestores_compartilhados c
               join public.gestores g on g.id = c.ve_gestor_id and g.ativo
               where c.gestor_id = public.meu_gestor() and c.ve_gestor_id = p_gestor))
$$;
revoke execute on function public.acessa_gestor(uuid) from public, anon;
grant execute on function public.acessa_gestor(uuid) to authenticated;

create or replace function public.pode_ver_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then public.acessa_gestor(p_gestor)
    else public.pode_ver_equipe(p_equipe)
  end
$$;

create or replace function public.pode_gerir_funcionario(p_equipe text, p_gestor uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select case public.meu_perfil()
    when 'gestor' then public.acessa_gestor(p_gestor)
    when 'administrador' then public.pode_ver_equipe(p_equipe)
    when 'geral' then true
    else false
  end
$$;

-- Cadastro (019): o gestor edita também os funcionários do gestor compartilhado.
do $$
declare v_def text;
  v_antes constant text := $q$when 'gestor' then f.gestor_id = v_gestor$q$;
  v_depois constant text := $q$when 'gestor' then public.acessa_gestor(f.gestor_id)$q$;
begin
  v_def := pg_get_functiondef('public.salvar_funcionario(uuid,text,text,text,text,text,boolean,timestamptz)'::regprocedure);
  if position(v_depois in v_def) = 0 then
    if position(v_antes in v_def) = 0 then
      raise exception 'salvar_funcionario diferente da versão da 019; revise a 025 antes de aplicar';
    end if;
    execute replace(v_def, v_antes, v_depois);
  end if;
end $$;

commit;
