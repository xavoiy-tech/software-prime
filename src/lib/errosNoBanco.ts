// Destino das falhas no banco (T-10, parte B): só chama `registrar_erro`. O texto já chega limpo (src/domain/erros.ts) e o
// banco corta de novo nos limites e limita a quantidade por pessoa. Quem chama (`registrarErro`) ignora falha daqui.
import type { RegistroDeErro } from '@/domain/erros'
import { supabase } from './supabase'

export async function enviarErroParaOBanco(registro: RegistroDeErro): Promise<void> {
  // Sem login o banco recusa; nem tenta (falha na tela de entrada não tem quem registre).
  const { data } = await supabase.auth.getSession()
  if (!data.session) return
  // O programa do navegador não traz dado de pessoa; é só para saber em que navegador a falha acontece.
  const navegador = globalThis.navigator?.userAgent?.slice(0, 300) || undefined
  await supabase.rpc('registrar_erro', {
    p_origem: registro.origem,
    p_rota: registro.rota,
    p_mensagem: registro.mensagem,
    p_codigo: registro.codigo ?? undefined,
    p_pilha: registro.pilha ?? undefined,
    p_versao: registro.versao,
    p_navegador: navegador,
  })
}
