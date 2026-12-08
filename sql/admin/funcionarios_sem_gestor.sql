-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Funcionários ativos sem gestor: nenhum login de gestor os vê. Só lê dados.
-- Ligue cada um com trocar_gestor.sql ou pelo aplicativo (Funcionários → Editar → Gestor).
select nome, matricula, equipe from public.funcionarios
where ativo and gestor_id is null
order by equipe, nome;
