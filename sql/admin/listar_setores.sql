-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Setores existentes e quantos funcionários e logins cada um tem.
-- Não há tabela de setores: o setor é o texto em funcionarios.equipe e perfil_equipes.equipe.
-- Grafias parecidas ('Equipe A' e 'equipe a') são setores diferentes. Use o nome exato da lista.
-- O SQL Editor mostra só o resultado da última consulta: selecione uma consulta e clique em Run.
select setor,
       count(*) filter (where origem = 'funcionario') as funcionarios,
       count(*) filter (where origem = 'login')       as logins
from (
  select btrim(equipe) as setor, 'funcionario' as origem from public.funcionarios where equipe is not null
  union all
  select btrim(equipe), 'login' from public.perfil_equipes
) s
group by setor
order by setor;

-- Novo setor: confira se o nome ainda não existe com outra grafia.
-- O resultado deve voltar vazio. Depois crie o administrador do setor com criar_login.sql.
select distinct equipe from (
  select equipe from public.funcionarios
  union select equipe from public.perfil_equipes
) s
where lower(btrim(equipe)) = lower(btrim('NOME_DO_SETOR'));
