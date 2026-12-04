-- Aplicar após 016 (ou após 013, em bancos sem o acesso por setor). Funciona com ou sem public.empresas.
--
-- Sem acordo ou convenção coletiva, a partir de 16/12/2026 valem 2 DSR em CADA semana
-- (Portaria MTE 2.041/2026, art. 4º, § 1º). A meta mensal ⌈dias × 2 ÷ 7⌉ (art. 4º, §§ 3º e 4º)
-- só vale no regime compensatório previsto em ACT/CCT. A meta 1+1+5 de dezembro/2026 é
-- política interna da empresa, configurável em public.config_escala.
--
-- Não regrava funcionários nem jornadas. As validações valem para lançamentos novos ou alterados.
begin;

-- 0. Município do funcionário (coluna "Municipio" da planilha de ativos). Opcional; usado nos feriados municipais.
alter table public.funcionarios add column if not exists municipio text;
alter table public.funcionarios drop constraint if exists funcionario_municipio_valido;
alter table public.funcionarios add constraint funcionario_municipio_valido
  check (municipio is null or length(btrim(municipio)) between 1 and 80);

-- Compara municípios sem diferenciar maiúsculas, acentos e espaços ("Feira de Santana" = "FEIRA DE SANTANA").
create or replace function public.normalizar_municipio(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(pg_catalog.regexp_replace(pg_catalog.translate(upper(btrim(coalesce(p,''))),
    'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC'),'\s+',' ','g'),'')
$$;

-- 1. Configuração da escala (uma linha). Alterar pelo SQL Editor; a tela só lê.
-- Feriado: {"data":"AAAA-MM-DD","nome":"..."} vale para todos; com "municipio":"..." vale só para quem trabalha lá.
create or replace function public.feriados_escala_validos(p_feriados jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select pg_catalog.jsonb_typeof(p_feriados) = 'array' and not exists(
    select 1 from pg_catalog.jsonb_array_elements(p_feriados) f
    where pg_catalog.jsonb_typeof(f) <> 'object'
      or coalesce(f->>'data','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or length(btrim(coalesce(f->>'nome',''))) not between 1 and 80
      or (f ? 'municipio' and length(btrim(coalesce(f->>'municipio',''))) not between 1 and 80))
$$;

create table if not exists public.config_escala (
  id integer primary key default 1 check (id = 1),
  regras jsonb not null default '{"regime_dsr":"semanal","meta_dez_2026":"aviso","comercio":false,"jornada_min":480,"dia_inicio_ciclo":16}'::jsonb,
  feriados jsonb not null default '[]'::jsonb,
  atualizado_em timestamptz not null default now(),
  constraint config_escala_regras_validas check (
    jsonb_typeof(regras) = 'object'
    and coalesce(regras->>'regime_dsr','semanal') in ('semanal','compensatorio')
    and coalesce(regras->>'meta_dez_2026','aviso') in ('obrigatoria','aviso','off')
    and coalesce(regras->>'comercio','false') in ('true','false')
    and case when coalesce(regras->>'jornada_min','480') ~ '^[0-9]{3}$'
      then (coalesce(regras->>'jornada_min','480'))::integer between 240 and 600 else false end
    -- Ciclo da escala na tela (16 = do dia 16 ao dia 15 do mês seguinte). A regra legal é semanal.
    and case when coalesce(regras->>'dia_inicio_ciclo','16') ~ '^[0-9]{1,2}$'
      then (coalesce(regras->>'dia_inicio_ciclo','16'))::integer between 1 and 28 else false end
  ),
  constraint config_escala_feriados_validos check (public.feriados_escala_validos(feriados))
);
insert into public.config_escala(id) values (1) on conflict (id) do nothing;

create or replace function public.config_escala_tocar() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := now();
  return new;
end $$;
drop trigger if exists config_escala_tocar on public.config_escala;
create trigger config_escala_tocar before update on public.config_escala
for each row execute function public.config_escala_tocar();

-- Instalações com a tabela opcional empresas: aproveita feriados já cadastrados nela.
do $$
declare v_feriados jsonb;
begin
  if pg_catalog.to_regclass('public.empresas') is not null and exists(
    select 1 from information_schema.columns
    where table_schema='public' and table_name='empresas' and column_name='feriados') then
    execute 'select feriados from public.empresas order by atualizado_em desc limit 1' into v_feriados;
    if v_feriados is not null and public.feriados_escala_validos(v_feriados) and v_feriados <> '[]'::jsonb then
      update public.config_escala set feriados = v_feriados
        where id = 1 and feriados = '[]'::jsonb;
    end if;
  end if;
end $$;

alter table public.config_escala enable row level security;
revoke all on public.config_escala from anon, authenticated;
grant select on public.config_escala to authenticated;
drop policy if exists config_escala_ler on public.config_escala;
create policy config_escala_ler on public.config_escala for select to authenticated using (true);

create or replace function public.config_escala_valor(p_chave text) returns text
language sql stable security definer set search_path = '' as $$
  select regras->>p_chave from public.config_escala where id = 1
$$;

-- Feriado nacional ou cadastrado pela empresa para todos (estadual) não conta como DSR.
create or replace function public.eh_feriado_escala(p_data date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.eh_feriado_nacional(p_data) or exists(
    select 1 from public.config_escala c, pg_catalog.jsonb_array_elements(c.feriados) f
    where c.id = 1 and f->>'data' = pg_catalog.to_char(p_data,'YYYY-MM-DD')
      and public.normalizar_municipio(f->>'municipio') is null)
$$;

-- Feriado para esta pessoa: nacional, da empresa para todos, ou municipal do município dela.
create or replace function public.eh_feriado_funcionario(p_funcionario uuid, p_data date) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.eh_feriado_escala(p_data) or exists(
    select 1 from public.config_escala c, pg_catalog.jsonb_array_elements(c.feriados) f,
      public.funcionarios fu
    where c.id = 1 and fu.id = p_funcionario and f->>'data' = pg_catalog.to_char(p_data,'YYYY-MM-DD')
      and public.normalizar_municipio(f->>'municipio') = public.normalizar_municipio(fu.municipio))
$$;

-- 2. Validação de DSR.
create or replace function public.validar_dsr_mensal_trigger() returns trigger
language plpgsql set search_path = '' as $$
declare v_inicio date; v_fim date; v_minimo integer; v_janela date; v_disponiveis integer;
  v_regime text; v_meta text; v_semana date; v_mensagem text;
begin
  if new.situacao not in ('trabalho','feriado') then return new; end if;
  if tg_op = 'UPDATE' then
    if old.situacao = new.situacao and old.funcionario_id = new.funcionario_id and old.data = new.data then
      return new;
    end if;
  end if;
  -- Mesmo bloqueio das RPCs para serializar a contagem por funcionário.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.funcionario_id::text,0));
  v_regime := coalesce(public.config_escala_valor('regime_dsr'),'semanal');
  v_meta := coalesce(public.config_escala_valor('meta_dez_2026'),'aviso');

  -- A. Regra legal sem ACT/CCT: 2 DSR em cada semana de segunda a domingo.
  -- Na semana da transição (14 a 20/12/2026), contam somente os dias a partir de 16/12.
  if v_regime = 'semanal' then
    v_semana := new.data - (extract(isodow from new.data)::integer - 1);
    if v_semana + 6 >= date '2026-12-16' then
      v_inicio := greatest(v_semana, date '2026-12-16');
      v_fim := v_semana + 6;
      select count(*) into v_disponiveis from pg_catalog.generate_series(0, v_fim - v_inicio) g(n)
        where not public.eh_feriado_funcionario(new.funcionario_id, v_inicio + g.n) and not exists(
          select 1 from public.jornadas where funcionario_id = new.funcionario_id
            and data = v_inicio + g.n and situacao in ('trabalho','feriado'));
      if v_disponiveis < 2 then
        raise exception 'Bloqueado: a semana de % a % precisa de 2 DSR (Portaria MTE 2.041/2026, art. 4º, § 1º). Restariam % dias para DSR.',
          pg_catalog.to_char(v_inicio,'DD/MM/YY'), pg_catalog.to_char(v_fim,'DD/MM/YY'), v_disponiveis
          using errcode = '23514';
      end if;
    end if;
  end if;

  -- B. Metas por período: regime compensatório (ACT/CCT), meta histórica até nov/2026
  -- ou meta 1+1+5 de dez/2026 quando a empresa a tornar obrigatória.
  if v_regime = 'compensatorio' or new.data < date '2026-12-01'
     or (new.data <= date '2026-12-31' and v_meta = 'obrigatoria') then
    select inicio, fim, minimo into strict v_inicio, v_fim, v_minimo
      from public.periodos_dsr(new.data) where new.data between inicio and fim;
    select count(*) into v_disponiveis from pg_catalog.generate_series(0, v_fim - v_inicio) g(n)
      where not public.eh_feriado_funcionario(new.funcionario_id, v_inicio + g.n) and not exists(
        select 1 from public.jornadas where funcionario_id = new.funcionario_id
          and data = v_inicio + g.n and situacao in ('trabalho','feriado'));
    if v_disponiveis < v_minimo then
      v_mensagem := case
        when v_regime = 'compensatorio' then 'Bloqueado: o regime compensatório (ACT/CCT) exige %s DSR de %s a %s. Restariam %s dias para DSR.'
        when new.data < date '2026-12-01' then 'Bloqueado: são obrigatórias %s DSR no período de %s a %s. Restariam %s dias para DSR.'
        else 'Bloqueado pela meta da empresa (política interna, não exigida pela Portaria): %s DSR de %s a %s. Restariam %s dias para DSR.'
      end;
      raise exception '%', pg_catalog.format(v_mensagem, v_minimo,
        pg_catalog.to_char(v_inicio,'DD/MM/YY'), pg_catalog.to_char(v_fim,'DD/MM/YY'), v_disponiveis)
        using errcode = '23514';
    end if;
  end if;

  -- C. Sete dias consecutivos continuam proibidos.
  if new.situacao = 'trabalho' then
    for v_janela in select new.data + g.n from pg_catalog.generate_series(-6,0) g(n) loop
      if v_janela + 6 >= date '2026-12-16' and
        (select count(*) from public.jornadas where funcionario_id = new.funcionario_id
          and situacao = 'trabalho' and data between v_janela and v_janela + 6) = 7 then
        raise exception 'Bloqueado: sete dias consecutivos não são permitidos na escala 5x2.' using errcode = '23514';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- 3. Publicação da escala gerada: uma transação, sem estados intermediários inválidos.
-- Ordem: remoções e folgas, depois feriados, por último trabalhos. A tela envia lotes de até 40 pessoas.
create or replace function public.salvar_escala_lote(p_itens jsonb, p_sobrescrever boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_func record; v_item record; v_atual public.jornadas; v_fase integer; v_conflitos integer;
  v_inseridos integer := 0; v_alterados integer := 0; v_removidos integer := 0; v_mantidos integer := 0;
begin
  if auth.uid() is null then raise exception 'Sessão expirada' using errcode = '42501'; end if;
  if coalesce(public.meu_perfil(),'') not in ('administrador','gestor') then
    raise exception 'Sem permissão para publicar escalas' using errcode = '42501';
  end if;
  if pg_catalog.jsonb_typeof(p_itens) is distinct from 'array'
     or pg_catalog.jsonb_array_length(p_itens) not between 1 and 5000 then
    raise exception 'Lote inválido: envie de 1 a 5000 itens por chamada' using errcode = '22023';
  end if;
  if exists(select 1 from pg_catalog.jsonb_array_elements(p_itens) e
      where pg_catalog.jsonb_typeof(e) <> 'object'
        or coalesce(e->>'funcionario_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        or coalesce(e->>'data','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
        or coalesce(e->>'situacao','') not in ('','trabalho','folga','feriado')) then
    raise exception 'Lote inválido: funcionário, data ou situação' using errcode = '22023';
  end if;
  if (select count(*) <> count(distinct (e->>'funcionario_id', e->>'data'))
      from pg_catalog.jsonb_array_elements(p_itens) e) then
    raise exception 'Lote inválido: funcionário e data repetidos' using errcode = '22023';
  end if;

  for v_func in select distinct (e->>'funcionario_id')::uuid as id
      from pg_catalog.jsonb_array_elements(p_itens) e order by 1 loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_func.id::text,0));
    select equipe, ativo into v_item from public.funcionarios where id = v_func.id;
    if not found then raise exception 'Funcionário inexistente no lote' using errcode = '23503'; end if;
    if not public.pode_gerir_equipe(v_item.equipe) then
      raise exception 'Sem permissão para a equipe %', coalesce(v_item.equipe,'(sem equipe)') using errcode = '42501';
    end if;
    if not v_item.ativo then
      raise exception 'O lote inclui funcionário desativado' using errcode = '42501';
    end if;
  end loop;

  if not p_sobrescrever then
    select count(*) into v_conflitos from pg_catalog.jsonb_array_elements(p_itens) e
      join public.jornadas j on j.funcionario_id = (e->>'funcionario_id')::uuid and j.data = (e->>'data')::date
      where j.situacao is distinct from nullif(e->>'situacao','');
    if v_conflitos > 0 then
      raise exception 'Há % lançamentos existentes diferentes no período. Confirme a substituição para publicar.', v_conflitos
        using errcode = '40001';
    end if;
  end if;

  for v_fase in 1..3 loop
    for v_item in
      select (e->>'funcionario_id')::uuid as funcionario, (e->>'data')::date as dia, nullif(e->>'situacao','') as situacao
        from pg_catalog.jsonb_array_elements(p_itens) e
        where case v_fase
          when 1 then coalesce(nullif(e->>'situacao',''),'folga') = 'folga'
          when 2 then e->>'situacao' = 'feriado'
          else e->>'situacao' = 'trabalho' end
        order by 1, 2
    loop
      select * into v_atual from public.jornadas
        where funcionario_id = v_item.funcionario and data = v_item.dia for update;
      if found then
        if v_item.situacao is null then
          delete from public.jornadas where id = v_atual.id;
          v_removidos := v_removidos + 1;
        elsif v_atual.situacao = v_item.situacao then
          v_mantidos := v_mantidos + 1;
        else
          update public.jornadas set situacao = v_item.situacao, atualizado_por = auth.uid() where id = v_atual.id;
          v_alterados := v_alterados + 1;
        end if;
      elsif v_item.situacao is not null then
        insert into public.jornadas(funcionario_id, data, situacao, criado_por, atualizado_por)
          values (v_item.funcionario, v_item.dia, v_item.situacao, auth.uid(), auth.uid());
        v_inseridos := v_inseridos + 1;
      end if;
    end loop;
  end loop;
  return pg_catalog.jsonb_build_object('inseridos', v_inseridos, 'alterados', v_alterados,
    'removidos', v_removidos, 'mantidos', v_mantidos);
end $$;

-- 4. Importação de funcionários a partir do Excel de ativos.
-- Mesmo acesso do cadastro (migrações 014–016): o login geral importa em qualquer setor; o
-- administrador, só no próprio setor. Em bancos sem o perfil 'geral', vale só o administrador.
-- Recebe apenas nome, sexo, cargo, setor (equipe), matrícula e município; documentos pessoais não são aceitos.
create or replace function public.importar_funcionarios(p_itens jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_item record; v_id uuid; v_atual text; v_inseridos integer := 0; v_atualizados integer := 0;
  v_perfil text := public.meu_perfil();
begin
  if v_perfil is null or v_perfil not in ('administrador','geral') then
    raise exception 'Somente administrador ou login geral importa funcionários' using errcode = '42501';
  end if;
  if pg_catalog.jsonb_typeof(p_itens) is distinct from 'array'
     or pg_catalog.jsonb_array_length(p_itens) not between 1 and 5000 then
    raise exception 'Importação inválida: envie de 1 a 5000 funcionários' using errcode = '22023';
  end if;
  for v_item in
    select btrim(coalesce(e->>'nome','')) as nome, e->>'sexo' as sexo,
           btrim(coalesce(e->>'cargo','')) as cargo,
           nullif(btrim(coalesce(e->>'equipe','')),'') as equipe,
           nullif(btrim(coalesce(e->>'matricula','')),'') as matricula,
           nullif(btrim(coalesce(e->>'municipio','')),'') as municipio, n
      from pg_catalog.jsonb_array_elements(p_itens) with ordinality t(e, n)
      order by n
  loop
    if length(v_item.nome) not between 1 and 60 or coalesce(v_item.sexo,'') not in ('M','F')
       or length(v_item.cargo) > 40 or length(coalesce(v_item.equipe,'')) > 80
       or length(coalesce(v_item.matricula,'')) > 80 or length(coalesce(v_item.municipio,'')) > 80 then
      raise exception 'Linha % da importação: nome, sexo, cargo, setor ou matrícula inválidos', v_item.n
        using errcode = '22023';
    end if;
    if v_item.equipe is null then
      raise exception 'Linha % da importação: informe o setor', v_item.n using errcode = '22023';
    end if;
    if v_perfil = 'administrador' and not public.pode_gerir_equipe(v_item.equipe) then
      raise exception 'Linha % da importação: setor "%" fora do seu acesso. Use o login geral para importar outros setores.', v_item.n, v_item.equipe
        using errcode = '42501';
    end if;
    v_id := null;
    if v_item.matricula is not null then
      select id, equipe into v_id, v_atual from public.funcionarios where matricula = v_item.matricula;
      -- O administrador não move pessoas de outro setor para o seu.
      if v_id is not null and v_perfil = 'administrador' and not public.pode_gerir_equipe(v_atual) then
        raise exception 'Linha % da importação: a matrícula % pertence a outro setor', v_item.n, v_item.matricula
          using errcode = '42501';
      end if;
    end if;
    if v_id is null then
      select id into v_id from public.funcionarios
        where lower(nome) = lower(v_item.nome) and equipe is not distinct from v_item.equipe
          and (matricula is null or v_item.matricula is null)
        order by ativo desc limit 1;
    end if;
    if v_id is null then
      insert into public.funcionarios(nome, sexo, cargo, matricula, equipe, municipio, ativo)
        values (v_item.nome, v_item.sexo, v_item.cargo, v_item.matricula, v_item.equipe, v_item.municipio, true);
      v_inseridos := v_inseridos + 1;
    else
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_id::text,0));
      update public.funcionarios set nome = v_item.nome, sexo = v_item.sexo, cargo = v_item.cargo,
        equipe = v_item.equipe, matricula = coalesce(v_item.matricula, matricula),
        municipio = coalesce(v_item.municipio, municipio), ativo = true
        where id = v_id;
      v_atualizados := v_atualizados + 1;
    end if;
  end loop;
  return pg_catalog.jsonb_build_object('inseridos', v_inseridos, 'atualizados', v_atualizados);
end $$;

revoke execute on function public.feriados_escala_validos(jsonb), public.config_escala_tocar(),
  public.config_escala_valor(text), public.eh_feriado_escala(date), public.eh_feriado_funcionario(uuid, date),
  public.validar_dsr_mensal_trigger()
  from public, anon, authenticated;
revoke execute on function public.salvar_escala_lote(jsonb, boolean), public.importar_funcionarios(jsonb)
  from public, anon;
grant execute on function public.salvar_escala_lote(jsonb, boolean), public.importar_funcionarios(jsonb)
  to authenticated;
commit;
