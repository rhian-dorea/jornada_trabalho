-- ATENÇÃO (repositório público): copie este modelo para sql/admin/privado/ antes de preencher com e-mails,
-- nomes ou matrículas reais. A pasta privado/ é ignorada pelo git; aqui fica só o modelo.
-- Cadastra funcionários em um setor. Prefira o app (Funcionários → Novo funcionário),
-- que preenche o setor do administrador e passa pelas validações da RPC.
-- Use este script para vários cadastros de uma vez ou para um setor ainda sem administrador.
--   nome: até 60 caracteres     sexo: 'M' ou 'F' (define a regra dos domingos)
--   cargo: até 40 caracteres    matrícula: opcional (null), sem repetir
--   Cargos do app: Despachante, Supervisor, Coordenador, Analista.
-- O SQL Editor grava direto na tabela: a auditoria registra usuario_id vazio.
insert into public.funcionarios (nome, sexo, cargo, matricula, equipe)
values
  ('Nome Completo', 'F', 'Despachante', null,   btrim('NOME_DO_SETOR')),
  ('Outro Nome',    'M', 'Supervisor',  '1234', btrim('NOME_DO_SETOR'))
returning id, nome, equipe;
