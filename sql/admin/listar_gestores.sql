-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Gestores, login ligado e quantidade de funcionários ativos. Só lê dados.
-- A linha "(sem gestor)" conta os funcionários ativos sem gestor: nenhum login de gestor os vê.
-- Para ver quem são, use funcionarios_sem_gestor.sql.
select g.nome as gestor, g.ativo, u.email as login, p.perfil,
  count(f.id) filter (where f.ativo) as funcionarios_ativos
from public.gestores g
left join auth.users u on u.id = g.usuario_id
left join public.perfis p on p.id = g.usuario_id
left join public.funcionarios f on f.gestor_id = g.id
group by g.nome, g.ativo, u.email, p.perfil
union all
select '(sem gestor)', null, null, null, count(*)
from public.funcionarios where ativo and gestor_id is null
order by 1;
