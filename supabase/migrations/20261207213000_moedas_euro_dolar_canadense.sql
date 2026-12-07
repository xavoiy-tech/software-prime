-- T-122: euro e dólar canadense para fornecedores (valores que o externo cobra e cotação do orçamento).
-- Só acrescenta valores ao tipo `moeda`: nada muda no que já está gravado e a versão publicada continua funcionando.
-- Os valores novos não podem ser usados nesta mesma migração (o Postgres recusa antes do commit).
-- Orçamento e cadastro do cliente seguem em R$ e US$ (opção de tela). Os preços de cartório
-- (configuracao_empresa.moeda_precos) também não mudam.

alter type public.moeda add value if not exists 'EUR';
alter type public.moeda add value if not exists 'CAD';
