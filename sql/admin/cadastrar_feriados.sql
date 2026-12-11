-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Feriados da empresa (estaduais e municipais). Requer a migração 017.
-- Cole no SQL Editor, ajuste as datas e clique em Run. Feriados nacionais já são automáticos.
--   Sem "municipio": vale para todos (ex.: 2/7, Feriado estadual).
--   Com "municipio": vale só para quem tem esse município no cadastro (maiúsculas e acentos não importam).
-- As datas municipais devem ser confirmadas pelo RH. Feriado não conta como DSR.

-- 1. Conferir a configuração atual.
--    Padrão: regime_dsr = semanal, meta_dez_2026 = aviso, dia_inicio_ciclo = 1 (mês do calendário, migração 028).
select regras, feriados from public.config_escala;

-- 2. Municípios cadastrados (use exatamente estes nomes nos feriados municipais).
select municipio, count(*) as funcionarios
from public.funcionarios
where ativo
group by municipio
order by funcionarios desc;

-- 3. Substituir a lista inteira de feriados da empresa.
update public.config_escala set feriados = '[
  {"data":"2027-07-02","nome":"Feriado estadual"},
  {"data":"AAAA-MM-DD","nome":"Feriado municipal","municipio":"CIDADE B"}
]'::jsonb where id = 1
returning feriados;

-- 4. Ou acrescentar um feriado sem apagar os outros:
-- update public.config_escala
-- set feriados = feriados || '[{"data":"AAAA-MM-DD","nome":"Nome do feriado","municipio":"CIDADE E"}]'::jsonb
-- where id = 1
-- returning feriados;
