# Logins, setores e funcionários

Todos os comandos ficam em [`sql/admin/`](../sql/admin/). No **SQL Editor** do projeto correto, abra uma nova consulta, cole o arquivo, substitua os valores em maiúsculas ou de exemplo e execute. Cada comando devolve as linhas gravadas; **0 linhas** significa que nada foi alterado.

| Preciso… | Arquivo |
| --- | --- |
| Ver os setores e conferir um nome novo | [listar_setores.sql](../sql/admin/listar_setores.sql) |
| Cadastrar um login com perfil e setor | [criar_login.sql](../sql/admin/criar_login.sql) |
| Cadastrar um administrador de setor, ou passar um login existente para administrador | [criar_administrador.sql](../sql/admin/criar_administrador.sql) |
| Vincular setor a um login que não tem nenhum | [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql) |
| Mudar o setor de um login | [transferir_login.sql](../sql/admin/transferir_login.sql) |
| Cadastrar funcionários em um setor | [adicionar_funcionarios.sql](../sql/admin/adicionar_funcionarios.sql) |
| Mudar o setor de um funcionário | [mover_funcionario.sql](../sql/admin/mover_funcionario.sql) |
| Cadastrar um login geral (todos os setores) | [criar_login_geral.sql](../sql/admin/criar_login_geral.sql) |
| Passar um login existente para geral | [tornar_geral.sql](../sql/admin/tornar_geral.sql) |
| Cadastrar um login gerente (todos os gestores, só consulta; requer a 020) | [criar_login_gerente.sql](../sql/admin/criar_login_gerente.sql) |
| Cadastrar um login da diretoria (só a página Escalas, só consulta e extração; requer a 034) | [criar_login_diretoria.sql](../sql/admin/criar_login_diretoria.sql) |
| Cadastrar feriados estaduais e municipais (requer a 017) | [cadastrar_feriados.sql](../sql/admin/cadastrar_feriados.sql) |
| Ver quais migrações já estão aplicadas | [verificar_migracoes.sql](../sql/admin/verificar_migracoes.sql) |
| Importar a planilha Matrícula → Gestor (requer a 018) | [importar_gestores.sql](../sql/admin/importar_gestores.sql) |
| Ligar o e-mail (login) de um ou vários gestores | [vincular_login_gestor.sql](../sql/admin/vincular_login_gestor.sql) |
| Dois ou mais gestores verem os mesmos funcionários (requer a 025) | [compartilhar_gestores.sql](../sql/admin/compartilhar_gestores.sql) |
| Trocar o gestor de um funcionário | [trocar_gestor.sql](../sql/admin/trocar_gestor.sql) |
| Ver gestores, logins e quantos funcionários estão sem gestor | [listar_gestores.sql](../sql/admin/listar_gestores.sql) |
| Ver quais funcionários estão sem gestor | [funcionarios_sem_gestor.sql](../sql/admin/funcionarios_sem_gestor.sql) |

## O que é um setor

Não há tabela de setores. O setor é o texto da coluna `equipe` em `funcionarios` (pessoas da escala) e em `perfil_equipes` (logins). Um login só enxerga funcionários cujo setor tem **exatamente** o mesmo texto: maiúsculas, acentos e espaços contam. `Equipe A` e `equipe a` são setores diferentes, e um login com grafia errada entra no aplicativo e vê a escala vazia, sem erro. Os scripts aplicam `btrim` para remover espaços nas pontas; o restante da grafia é responsabilidade de quem executa. Por isso, comece sempre por [listar_setores.sql](../sql/admin/listar_setores.sql) e copie o nome da lista.

Desde a [migração 014](../sql/014_acesso_por_setor.sql), cada login tem um único setor, inclusive o administrador. Um administrador não vê nem cadastra funcionários de outro setor. A exceção é o [login geral](#login-geral), que consulta todos os setores e cadastra funcionários em qualquer um deles.

## Criar um setor

1. Execute a segunda consulta de [listar_setores.sql](../sql/admin/listar_setores.sql) com o nome desejado. O resultado deve voltar vazio; se aparecer um nome parecido, use o existente.
2. Crie o administrador do setor com [criar_administrador.sql](../sql/admin/criar_administrador.sql) (e-mail, nome e setor). O setor passa a existir com esse vínculo. O mesmo script passa para administrador uma conta que já tem outro perfil, trocando o setor pelo informado.
3. Cadastre os funcionários: pelo aplicativo, entrando com esse administrador, ou com [adicionar_funcionarios.sql](../sql/admin/adicionar_funcionarios.sql).
4. Crie os demais logins (gestores e consulta) com o mesmo nome de setor.

## Cadastrar um login

1. No projeto correto do Supabase, abra **Authentication → Users → Add user**. Crie o usuário com e-mail e senha ou envie um convite. O Supabase Auth administra a senha, a confirmação de e-mail e a identidade de login. Não insira contas diretamente em `auth.users` pelo SQL. [Guia oficial de usuários](https://supabase.com/docs/guides/auth/users)
2. Execute [criar_login.sql](../sql/admin/criar_login.sql) com o e-mail dessa conta, o nome, o perfil e o setor. O script localiza o UID pelo e-mail, cria o perfil e vincula o setor em uma única operação.

| Perfil | Acesso no próprio setor |
| --- | --- |
| `administrador` | Cadastra funcionários e altera a escala |
| `gestor` | Altera a escala **somente dos funcionários ligados a ele**, em qualquer setor; não cadastra funcionários. Com a 018, o setor do login não vale para o gestor: veja [Gestor por matrícula](#gestor-por-matrícula) |
| `funcionario` | Somente consulta. Em bancos sem a migração 006, use o nome legado `visualizacao` |

Para acessar todos os setores, use o [login geral](#login-geral) em vez deste script.

O script é para contas sem perfil: a chave primária de `perfis` impede sobrescrever um perfil existente por engano. Se o resultado vier com 0 linhas, o e-mail não existe no Auth. Podem existir vários administradores, inclusive no mesmo setor.

Para promover um gestor ativo já cadastrado:

```sql
update public.perfis
set perfil = 'administrador'
where id = (select id from auth.users where lower(email) = lower('pessoa@empresa.com.br'))
  and perfil = 'gestor' and ativo
returning id, nome, perfil;
```

Para mudar o setor de um login, use [transferir_login.sql](../sql/admin/transferir_login.sql). Para um perfil antigo sem setor, use [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql); se o login já tiver outro setor, a 014 recusa o segundo vínculo.

## Login geral

O perfil `geral` consulta funcionários e escalas de **todos** os setores, inclusive funcionários legados sem setor. Ele também cadastra e edita funcionários de qualquer setor: nome, sexo, cargo, matrícula, setor e situação. Com a [migração 022](../sql/022_geral_altera_escalas.sql), altera escalas como o administrador, mas em qualquer setor: lança Trabalho/Folga/Feriado, publica a escala gerada e corrige o lançamento existente de funcionário desativado. Não tem setor próprio. Requer as migrações [015](../sql/015_login_geral.sql) e [016](../sql/016_geral_cadastra_funcionarios.sql); para alterar escalas, a 022.

- Conta nova: crie o usuário em **Authentication → Users → Add user** e execute [criar_login_geral.sql](../sql/admin/criar_login_geral.sql) com o e-mail.
- Login existente: execute [tornar_geral.sql](../sql/admin/tornar_geral.sql) com o e-mail. O vínculo com o setor antigo é removido e aparece na coluna `setor_removido`.

No aplicativo, o login geral vê todos os setores no mesmo calendário; o setor aparece ao lado do nome de cada pessoa. Em **Funcionários**, o campo **Setor** é uma lista com os setores existentes; para criar um, escolha **+ Adicionar outro setor** e digite o nome. Confira a grafia: um nome diferente cria outro setor. Para devolver o login a um setor:

```sql
update public.perfis set perfil = 'gestor'
where id = (select id from auth.users where lower(email) = lower('pessoa@empresa.com.br'))
  and perfil = 'geral'
returning id, nome, perfil;
```

Em seguida, execute [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql) com o setor.

## Gestor por matrícula

Com a [migração 018](../sql/018_gestor_por_matricula.sql), cada funcionário pode ter um gestor (tabela `gestores`, coluna `funcionarios.gestor_id`) e cada gestor pode ter um login. Um login com perfil `gestor` vê e altera a escala **somente** dos funcionários ligados a ele, mesmo que estejam em setores diferentes. O vínculo do gestor com um setor em `perfil_equipes` deixa de dar acesso. Administrador continua com o próprio setor; geral continua vendo todos; o perfil de consulta continua vendo o próprio setor.

1. Aplique a 018 no SQL Editor.
2. Importe a planilha com [importar_gestores.sql](../sql/admin/importar_gestores.sql): troque as linhas de exemplo pelos pares matrícula/gestor. A ligação é feita pela matrícula, ignorando zeros à esquerda (o Excel os remove quando a coluna é numérica). O resultado lista os funcionários por gestor e as matrículas da planilha que não existem no banco. Pode ser executado de novo sem duplicar.
3. Crie a conta de cada gestor em **Authentication → Users → Add user** e ligue-a com [vincular_login_gestor.sql](../sql/admin/vincular_login_gestor.sql): uma linha `('e-mail', 'NOME DO GESTOR')` por gestor, um ou vários de uma vez, com o nome exato de listar_gestores.sql. A coluna `situacao` mostra, linha a linha, se ligou ou se o e-mail/gestor não foi encontrado (essas linhas não alteram nada). O login passa ao perfil `gestor`; um e-mail fica com um gestor só.
4. Confira com [listar_gestores.sql](../sql/admin/listar_gestores.sql); a linha `(sem gestor)` conta os funcionários ativos sem gestor, que não aparecem para nenhum login de gestor. Para ver quem são, use [funcionarios_sem_gestor.sql](../sql/admin/funcionarios_sem_gestor.sql).

Com a [migração 019](../sql/019_gestor_cadastra_funcionarios.sql), o gestor também usa **Funcionários → Novo funcionário** e **Editar**: escolhe o setor, e quem ele cadastra fica ligado a ele automaticamente. Ele edita e desativa só os funcionários ligados a ele e não vê o campo Gestor.

No aplicativo, a lista de funcionários mostra o gestor de cada pessoa, e a busca aceita o nome do gestor. Administrador (no próprio setor) e geral (em qualquer setor) trocam o gestor em **Funcionários → Editar → Gestor**; novos cadastros já podem sair com gestor. Desativar um gestor (`gestores.ativo = false`) retira o acesso do login dele sem mudar os funcionários.

**Gestores que dividem a equipe (migração 025):** com [compartilhar_gestores.sql](../sql/admin/compartilhar_gestores.sql), dois ou mais gestores passam a ver e alterar os funcionários uns dos outros, como se fossem da própria equipe. Cada funcionário continua com um gestor só (o do cadastro); quem um deles cadastrar fica ligado a quem cadastrou e aparece para todos do grupo.

## Login gerente

Com a [migração 020](../sql/020_login_gerente.sql), o perfil `gerente` consulta escalas, a tabela do ciclo e a análise de DSR de todos os setores e de todos os gestores. Na página de escalas, o filtro **Gestores** escolhe todos, um ou vários gestores de uma vez (a escolha fica salva no navegador). O gerente não lança escala, não cadastra funcionários e não troca gestor. Crie a conta em **Authentication → Users** e execute [criar_login_gerente.sql](../sql/admin/criar_login_gerente.sql) com o e-mail e o nome. O login geral também tem o filtro por gestor.

## Login da diretoria

Com a [migração 034](../sql/034_login_diretoria.sql), o perfil `diretoria` vê só a página **Escalas**, com as escalas de todos os setores e de todos os gestores, nas visões Tabela, Mensal e Semanal.
- Usa os filtros de nome, função, cidade e gestores e extrai as planilhas (.xlsx).
- Não vê o filtro de DSR ("Falta ajustar o DSR", "Semana sem 2 DSR").
- Não tem Gerar escala, Padrão, Funcionários nem Jornada.
- Não lança, não limpa e não altera nada. No banco, as funções que gravam recusam esse perfil.

Para criar o login:
1. Crie a conta em *Authentication → Users*.
2. Rode [criar_login_diretoria.sql](../sql/admin/criar_login_diretoria.sql) com o e-mail e o nome. Use uma cópia em `sql/admin/privado/`.

## Adicionar funcionários a um setor

O caminho preferido é o aplicativo: entre como administrador do setor e use **Funcionários → Novo funcionário**. O setor é preenchido com o do login e o cadastro passa pelas validações da RPC `salvar_funcionario`.

Para vários cadastros de uma vez, ou para um setor ainda sem administrador, use [adicionar_funcionarios.sql](../sql/admin/adicionar_funcionarios.sql). Confira o sexo (define a regra dos domingos), o limite de 60 caracteres no nome e 40 no cargo, e que a matrícula não se repita. O SQL Editor grava direto na tabela, então a auditoria registra o cadastro sem `usuario_id`.

Para mudar o setor de um funcionário ou classificar um funcionário legado sem setor, use [mover_funcionario.sql](../sql/admin/mover_funcionario.sql). As jornadas acompanham o funcionário, com o histórico.

## Antes de aplicar a 014 em um banco existente

A migração aborta integralmente se encontrar mais de um setor por login. Prepare o mapa de setores no SQL Editor, usando o projeto atualizado até 013:

```sql
select p.id, p.nome, p.perfil, array_agg(pe.equipe) as setores
from public.perfis p left join public.perfil_equipes pe on pe.usuario_id=p.id
group by p.id, p.nome, p.perfil order by p.nome;
select id, nome, equipe from public.funcionarios order by equipe, nome;
```

- Login sem setor: [adicionar_ao_grupo.sql](../sql/admin/adicionar_ao_grupo.sql).
- Funcionário sem setor: [mover_funcionario.sql](../sql/admin/mover_funcionario.sql). Funcionários sem setor ficam invisíveis no aplicativo até serem classificados.
- Login com vários setores: escolha qual manter e remova os vínculos excedentes pelo par `usuario_id` e `equipe` no Table Editor.

Execute a 014 depois desse mapeamento e publique o frontend desta branch junto com a migração.

## Conferir pelo aplicativo

Entre com a conta criada. Um gestor deve conseguir editar a escala do setor. Um perfil de consulta deve conseguir ler essa escala. Se a lista estiver vazia, confira o vínculo e a grafia do setor com [listar_setores.sql](../sql/admin/listar_setores.sql).

As políticas de leitura de `perfis` e `perfil_equipes` usam o UID da sessão. Cada conta lê a própria linha de perfil e os próprios vínculos. Os funcionários da escala são registros operacionais separados das contas de login. A auditoria global fica disponível ao operador do banco no painel Supabase. O SQL Editor usa privilégios administrativos e por isso não representa a visão de um usuário conectado no aplicativo.
