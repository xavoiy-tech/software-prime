-- T-155 (passo 5): banco, agência e conta da própria empresa, para o texto da nota (resposta 11 da Fernanda, 11/12).
--   configuracao_empresa.banco, .agencia, .conta  texto como digitado; nulo = não cadastrado (a linha não sai).
-- Mesmo acesso das demais colunas da empresa (T-14): coordenação, comercial e financeiro leem (política e grant de
-- select da tabela); só a coordenação altera (política configuracao_empresa_alteracao e o grant por coluna abaixo).
-- A auditoria da tabela é sem valores: os dados do banco não são copiados para o histórico. Só dados da empresa;
-- dado bancário de pessoa continua nas tabelas restritas.

alter table public.configuracao_empresa
  add column banco text,
  add column agencia text,
  add column conta text;

comment on column public.configuracao_empresa.banco is 'Banco da própria empresa; sai no texto da nota (T-155).';
comment on column public.configuracao_empresa.agencia is 'Agência da conta da empresa.';
comment on column public.configuracao_empresa.conta is 'Conta da empresa, com o dígito.';

grant update (banco, agencia, conta) on table public.configuracao_empresa to authenticated;
