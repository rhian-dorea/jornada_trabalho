-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Execute após a 018. Importa a planilha Matrícula → Gestor.
-- Troque as linhas de exemplo em "insert into planilha" pelos dados da planilha (uma linha por funcionário).
-- Cria os gestores que ainda não existem e liga cada funcionário pela matrícula.
-- Matrícula salva como número no Excel perde zeros à esquerda: a comparação ignora esses zeros.
-- Não apaga nada: funcionários que não estão na planilha mantêm o gestor atual.
begin;
create temp table planilha (matricula text not null, gestor text not null) on commit drop;

insert into planilha (matricula, gestor) values
  ('000000', 'NOME DO GESTOR'),
  ('000001', 'NOME DO GESTOR');

insert into public.gestores (nome)
select distinct on (upper(btrim(gestor))) btrim(gestor) from planilha
where not exists (select 1 from public.gestores g where upper(btrim(g.nome)) = upper(btrim(planilha.gestor)))
order by upper(btrim(gestor));

update public.funcionarios f set gestor_id = g.id
from planilha p join public.gestores g on upper(btrim(g.nome)) = upper(btrim(p.gestor))
where ltrim(btrim(f.matricula), '0') = ltrim(btrim(p.matricula), '0')
  and f.gestor_id is distinct from g.id;

-- Resultado: funcionários ligados a cada gestor e, abaixo, matrículas da planilha sem cadastro no banco.
select 'Funcionários ligados' as resultado, g.nome as gestor, null::text as matricula, count(f.id) as quantidade
from public.gestores g left join public.funcionarios f on f.gestor_id = g.id
group by g.nome
union all
select 'Matrícula sem cadastro', p.gestor, p.matricula, null from planilha p
where not exists (select 1 from public.funcionarios f
  where ltrim(btrim(f.matricula), '0') = ltrim(btrim(p.matricula), '0'))
order by 1, 2, 3;
commit;
