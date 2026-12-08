-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Faz dois ou mais gestores verem e alterarem os mesmos funcionários (a soma das equipes deles).
-- Execute após a 025.
--
-- Passo a passo
-- 1. Veja o nome dos gestores em listar_gestores.sql.
-- 2. Troque as linhas de exemplo em "values" abaixo: uma linha por gestor do grupo.
--    Pode ser o nome inteiro ou um pedaço com % (ex.: '%MARIA SOUZA%'). Cada linha precisa achar
--    exatamente um gestor; mantenha as aspas simples e a última linha sem vírgula.
-- 3. Clique em Run e confira a lista no final: cada gestor aparece com todos os outros do grupo.
--
-- Cuidados
-- - Cada gestor precisa ter login ligado (vincular_login_gestor.sql) para entrar no site.
-- - Quem um deles cadastrar fica ligado a quem cadastrou, e os outros do grupo também veem.
-- - Rodar de novo não duplica nada. Para desfazer um grupo, veja o final do arquivo.
begin;
create temp table lista on commit drop as
select btrim(nome) as nome from (values
  ('NOME DO GESTOR'),
  ('OUTRO GESTOR')
) as v(nome);

do $$
declare r record; v_qtd integer;
begin
  if to_regclass('public.gestores_compartilhados') is null then
    raise exception 'Aplique a migração 025 antes';
  end if;
  for r in select nome from lista loop
    select count(*) into v_qtd from public.gestores g where upper(btrim(g.nome)) like upper(r.nome);
    if v_qtd <> 1 then
      raise exception 'A linha "%" encontrou % gestores (precisa ser 1). Confira em listar_gestores.sql', r.nome, v_qtd;
    end if;
  end loop;
end $$;

create temp table grupo on commit drop as
select distinct g.id, g.nome from lista l join public.gestores g on upper(btrim(g.nome)) like upper(l.nome);

insert into public.gestores_compartilhados(gestor_id, ve_gestor_id)
select a.id, b.id from grupo a cross join grupo b where a.id <> b.id
on conflict (gestor_id, ve_gestor_id) do nothing;

select g.nome as gestor, u.email as login,
  string_agg(v.nome, ', ' order by v.nome) as tambem_ve_os_funcionarios_de
from grupo g
left join auth.users u on u.id = (select usuario_id from public.gestores where id = g.id)
join public.gestores_compartilhados c on c.gestor_id = g.id
join public.gestores v on v.id = c.ve_gestor_id
group by g.nome, u.email
order by 1;
commit;

-- Desfazer (troque os nomes e rode só este trecho):
-- delete from public.gestores_compartilhados c
-- using public.gestores a, public.gestores b
-- where a.id = c.gestor_id and b.id = c.ve_gestor_id
--   and upper(a.nome) in ('NOME DO GESTOR', 'OUTRO GESTOR')
--   and upper(b.nome) in ('NOME DO GESTOR', 'OUTRO GESTOR');
