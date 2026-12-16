-- T-152 (Parte A, achado A-01): quem lê o cadastro de pessoas.
-- Regra (Fernanda, rodada 5, resposta 35; gestao/tarefas/T-152.md R1): contato (e-mail, telefone) e observações da
-- equipe e dos tradutores de fora são lidos pela coordenação, pelo comercial e pelo financeiro. Quem traduz (perfil
-- executor) lê só a própria linha: o login lê id, nome e perfil (src/lib/auth.tsx) e "Meus serviços" lê a marca da
-- função (src/lib/meusServicos.ts). Fila, histórico e avisos do executor vêm de funções security definer que já cortam
-- os dados dos outros (docs/14 §3.3).
-- Sem perfil ou com o acesso desativado, nada: perfil_atual() e pessoa_atual_id() já exigem pessoa ativa e acesso
-- ativo (T-19). Grants não mudam (select, insert, update para authenticated; nada para anon; sem delete). Inserção e
-- alteração continuam só da coordenação. CPF/CNPJ e dados bancários seguem em pessoas_dados_sensiveis (sem mudança).

drop policy pessoas_leitura on public.pessoas;

create policy pessoas_leitura on public.pessoas
for select to authenticated
using (
  public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[])
  or (public.perfil_atual() is not null and id = public.pessoa_atual_id())
);

comment on policy pessoas_leitura on public.pessoas is
  'T-152: coordenação, comercial e financeiro leem todas as pessoas; os demais perfis (executor) só a própria linha. '
  'Sem perfil ou com acesso desativado, nada.';
