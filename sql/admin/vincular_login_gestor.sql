-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Liga o e-mail (login) de cada gestor ao cadastro dele.
-- Execute após a 018 e a importação da planilha (importar_gestores.sql).
--
-- Passo a passo
-- 1. Veja o nome exato dos gestores em listar_gestores.sql.
--    A coluna "login" vazia indica gestor ainda sem e-mail.
-- 2. Crie a conta do gestor em Authentication → Users → Add user → Create new user
--    (e-mail + senha; marque "Auto Confirm User").
-- 3. Troque as linhas de exemplo em "values" abaixo: uma linha por gestor, ('e-mail', 'NOME DO GESTOR').
--    Pode ser um gestor só ou vários. Mantenha as aspas simples; a última linha não leva vírgula.
-- 4. Clique em Run e confira a coluna "situacao" de cada linha.
--
-- Cuidados
-- - A conta passa ao perfil 'gestor' e vê/altera só os funcionários ligados a esse gestor.
--   Se era administrador ou geral, perde esse acesso: use um e-mail próprio para cada gestor.
-- - Um e-mail fica com um gestor só; rodar de novo com outro gestor desfaz o vínculo antigo.
-- - Rodar de novo com o mesmo e-mail e gestor não duplica nada e reativa o gestor desativado.
-- - Maiúsculas e espaços nas pontas não importam; acentos e grafia do nome, sim.
-- - Linhas com problema (e-mail ou gestor não encontrado) não alteram nada; as demais são aplicadas.
begin;
create temp table lista on commit drop as
select btrim(email) as email, btrim(gestor) as gestor from (values
  ('pessoa@empresa.com.br', 'NOME DO GESTOR'),
  ('outra.pessoa@empresa.com.br', 'OUTRO GESTOR')
) as v(email, gestor);

do $$begin
  if exists (select 1 from lista group by lower(email) having count(distinct upper(gestor)) > 1) then
    raise exception 'O mesmo e-mail aparece com gestores diferentes na lista';
  end if;
  if exists (select 1 from lista group by upper(gestor) having count(distinct lower(email)) > 1) then
    raise exception 'O mesmo gestor aparece com e-mails diferentes na lista';
  end if;
end $$;

create temp table alvo on commit drop as
select distinct on (lower(l.email)) l.email, l.gestor, u.id as usuario_id, g.id as gestor_id, g.nome
from lista l
left join auth.users u on lower(u.email) = lower(l.email)
left join public.gestores g on upper(btrim(g.nome)) = upper(l.gestor)
order by lower(l.email);

insert into public.perfis (id, nome, perfil, ativo)
select usuario_id, nome, 'gestor', true from alvo
where usuario_id is not null and gestor_id is not null
on conflict (id) do update set perfil = 'gestor';

-- Solta os vínculos antigos dessas contas e desses gestores antes de ligar os novos.
update public.gestores g set usuario_id = null
from alvo a
where a.usuario_id is not null and a.gestor_id is not null
  and (g.usuario_id = a.usuario_id or g.id = a.gestor_id);
update public.gestores g set usuario_id = a.usuario_id, ativo = true
from alvo a
where a.usuario_id is not null and g.id = a.gestor_id;

select a.email, a.gestor,
  case
    when a.usuario_id is null then 'E-mail não existe em Authentication → Users'
    when a.gestor_id is null then 'Gestor não encontrado: confira o nome em listar_gestores.sql'
    when not p.ativo then 'Ligado, mas o login está inativo em perfis'
    else 'Ligado'
  end as situacao,
  p.perfil,
  (select count(*) from public.funcionarios f where f.gestor_id = a.gestor_id and f.ativo) as funcionarios_ativos
from alvo a left join public.perfis p on p.id = a.usuario_id
order by (a.usuario_id is not null and a.gestor_id is not null and p.ativo), a.gestor;
commit;
