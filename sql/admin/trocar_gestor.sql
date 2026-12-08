-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Execute após a 018. Troca o gestor de um funcionário pela matrícula.
-- Use o nome exato de listar_gestores.sql. Pelo aplicativo, administrador e geral fazem o mesmo
-- em Funcionários → Editar → Gestor.
-- 0 linhas no resultado: matrícula inexistente ou gestor não encontrado/inativo.
update public.funcionarios f set gestor_id = g.id
from public.gestores g
where ltrim(btrim(f.matricula), '0') = ltrim(btrim('000000'), '0')
  and upper(btrim(g.nome)) = upper(btrim('NOME DO GESTOR')) and g.ativo
returning f.nome, f.matricula, f.equipe, g.nome as gestor;
