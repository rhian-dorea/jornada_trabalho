-- Gestores, login vinculado e quantidade de funcionários. Só lê dados.
-- O SQL Editor mostra só o resultado da última consulta: selecione uma consulta e clique em Run.
select g.nome as gestor, g.ativo, u.email as login, p.perfil,
  count(f.id) filter (where f.ativo) as funcionarios_ativos
from public.gestores g
left join auth.users u on u.id = g.usuario_id
left join public.perfis p on p.id = g.usuario_id
left join public.funcionarios f on f.gestor_id = g.id
group by g.nome, g.ativo, u.email, p.perfil
order by g.nome;

-- Funcionários ativos sem gestor: nenhum login de gestor os vê.
select nome, matricula, equipe from public.funcionarios
where ativo and gestor_id is null
order by equipe, nome;
