-- Execute após a 018. Liga um gestor (pelo nome em listar_gestores.sql) à conta de login dele.
-- Crie antes a conta em Authentication → Users → Add user.
-- O login passa a ter o perfil 'gestor' e vê/altera somente os funcionários ligados a esse gestor.
-- Se a conta ainda não tem perfil, ele é criado com o nome do gestor.
-- 0 linhas no resultado: o e-mail não existe no Auth ou o nome do gestor não confere.
begin;
create temp table alvo on commit drop as
select u.id as usuario_id, g.id as gestor_id, g.nome
from auth.users u, public.gestores g
where lower(u.email) = lower('pessoa@empresa.com.br')
  and upper(btrim(g.nome)) = upper(btrim('NOME DO GESTOR'));

insert into public.perfis (id, nome, perfil, ativo)
select usuario_id, nome, 'gestor', true from alvo
on conflict (id) do update set perfil = 'gestor';

update public.gestores g set usuario_id = null
where g.usuario_id in (select usuario_id from alvo) and g.id not in (select gestor_id from alvo);
update public.gestores g set usuario_id = a.usuario_id, ativo = true
from alvo a where g.id = a.gestor_id;

select g.nome as gestor, p.nome as login, p.perfil, p.ativo,
  (select count(*) from public.funcionarios f where f.gestor_id = g.id) as funcionarios
from alvo a join public.gestores g on g.id = a.gestor_id join public.perfis p on p.id = a.usuario_id;
commit;
