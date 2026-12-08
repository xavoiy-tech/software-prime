-- T-83 (N-51, parte A2) — Arquivos do financeiro no Storage: o PDF da nota (bucket "notas") e o comprovante de
-- pagamento do cliente (bucket "comprovantes-recebimento", ligado ao job por jobs.comprovante_path). Regras: docs/14
-- §13, gestao/tarefas/T-83.md (R8, R11, R13; Plano §6).
--
-- Privados: o download é por URL assinada curta. Caminho AAAA/<uuid>.<ext>; o envio confere só o bucket e o perfil
-- (como o bucket "modelos", T-66). Cada envio é um objeto novo: ninguém altera nem apaga (sem política de update e
-- delete). O comercial também envia o comprovante (R8; T-29 pergunta 8). Não há "comprovantes-pagamento": o
-- pagamento a fornecedor não guarda comprovante (R11).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notas', 'notas', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'comprovantes-recebimento',
  'comprovantes-recebimento',
  false,
  10485760,
  array['application/pdf', 'image/png', 'image/jpeg']
)
on conflict (id) do nothing;

-- Financeiro do cliente: coordenação, comercial e financeiro leem e enviam; executor e visitante, nada.
create policy financeiro_arquivos_leitura on storage.objects
for select to authenticated
using (
  bucket_id in ('notas', 'comprovantes-recebimento')
  and public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[])
);

create policy financeiro_arquivos_envio on storage.objects
for insert to authenticated
with check (
  bucket_id in ('notas', 'comprovantes-recebimento')
  and public.tem_perfil(array['coordenacao', 'comercial', 'financeiro']::public.perfil[])
);
