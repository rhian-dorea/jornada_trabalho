-- Funcionários ativos sem gestor: nenhum login de gestor os vê. Só lê dados.
-- Ligue cada um com trocar_gestor.sql ou pelo aplicativo (Funcionários → Editar → Gestor).
select nome, matricula, equipe from public.funcionarios
where ativo and gestor_id is null
order by equipe, nome;
