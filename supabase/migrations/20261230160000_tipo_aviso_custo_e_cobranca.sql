-- T-195 — os dois tipos de aviso novos ao financeiro. Arquivo à parte: valor novo de enum não se usa na mesma transação
-- em que é criado. As funções que avisam ficam em 20261230170000_avisos_ao_financeiro.sql.

alter type public.tipo_aviso add value if not exists 'custo_informado';
alter type public.tipo_aviso add value if not exists 'cobranca_mudou';
