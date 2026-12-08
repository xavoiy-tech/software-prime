import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { estadoDoBotaoWord, PREFIXO_DA_FALTA_DO_WORD } from '@/domain/orcamento/botaoWord'
import { textoDoAvisoDoWord } from '@/domain/orcamento/conteudoWord'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import {
  contextoDoFormulario,
  type EntradaDoWordDoFormulario,
  modeloDoFormulario,
  wordDoFormulario,
} from '@/domain/orcamento/wordDoFormulario'
import { useAssinaturas, useConfiguracaoEmpresa } from '@/lib/configuracao'
import { usePessoas } from '@/lib/equipe'
import { registrarErro } from '@/lib/erros'
import { useModelosWord } from '@/lib/modelosWord'
import { ErroDoWord, FALHA_AO_GERAR } from '@/lib/word/erros'

export const MODELO_NAO_ENVIADO = 'O modelo de Word ainda não foi enviado. A coordenação envia em Configurações.'

interface Props {
  perfil: Perfil | null
  temJob: boolean
  /** Montada na hora do clique (sem os cadastros do Word, que o botão lê): reflete o orçamento como está. */
  entrada: () => Omit<EntradaDoWordDoFormulario, 'cadastros'> & {
    cadastros: Omit<EntradaDoWordDoFormulario['cadastros'], 'pessoas' | 'assinaturas' | 'pix'>
    padroes: { padraoApostila: number | null; padraoReconhecimento: number | null }
  }
  /** Leva a tela ao campo que falta. */
  aoFaltar: (campo: CampoDaFalta) => void
}

/**
 * Botão "Orçamento Word" (N-34, T-66 R14): baixa o .docx no modelo do consultor. Quando aparece, o que falta e o
 * conteúdo vêm do domínio; aqui só se lê o que o Word precisa e se chama a geração (carregada só no clique).
 */
export function BotaoWord({ perfil, temJob, entrada, aoFaltar }: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const pessoas = usePessoas()
  const assinaturas = useAssinaturas()
  const config = useConfiguracaoEmpresa()
  const modelos = useModelosWord()
  const ocupado = useRef(false)
  const [gerando, setGerando] = useState(false)
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [avisos, setAvisos] = useState<string[]>([])

  const pronto = !!pessoas.data && !!assinaturas.data && !!config.data && !!modelos.data
  if (!pronto) return null

  function montar() {
    const e = entrada()
    const cadastros = {
      ...e.cadastros,
      pessoas: pessoas.data ?? [],
      assinaturas: assinaturas.data ?? [],
      pix: { chave: config.data?.chavePix ?? null, tipo: config.data?.tipoChavePix ?? null },
    }
    return { ...e, cadastros }
  }

  const inicial = montar()
  const modelo = modeloDoFormulario(inicial)
  const estado = estadoDoBotaoWord({
    perfil,
    temJob,
    orcamento: inicial.calculo.paraValidar,
    contexto: contextoDoFormulario(inicial.calculo, inicial.catalogo, inicial.padroes),
    modelo,
  })
  if (estado.tipo === 'oculto') return null

  async function gerar() {
    if (ocupado.current) return
    setMensagem(null)
    setAvisos([])
    if (estado.tipo === 'falta') {
      setMensagem(`${PREFIXO_DA_FALTA_DO_WORD}${estado.falta.mensagem}`)
      aoFaltar(estado.falta.campo)
      return
    }
    const e = montar()
    const r = wordDoFormulario(e)
    if (!r.ok) {
      setMensagem(r.motivo)
      return
    }
    const arquivo = modelos.data?.find((m) => m.codigo === r.pedido.modelo)?.arquivoPath
    if (!arquivo) {
      setMensagem(MODELO_NAO_ENVIADO)
      return
    }
    const orcamentoId = e.estado.orc.id
    if (!orcamentoId) return
    ocupado.current = true
    setGerando(true)
    try {
      const { gerarWord } = await import('@/lib/word/gerarWord')
      const naGeracao = await gerarWord(qc, { orcamentoId, ...r.pedido, modeloPath: arquivo })
      avisar('Orçamento em Word gerado')
      setAvisos([...r.pedido.conteudo.avisos, ...naGeracao].map((a) => textoDoAvisoDoWord(a, r.pedido.conteudo)))
    } catch (erro) {
      // O motivo original, quando houver, é o que ajuda a corrigir (T-10).
      registrarErro((erro as Error).cause ?? erro, 'gravacao')
      setMensagem(erro instanceof ErroDoWord ? erro.message : FALHA_AO_GERAR)
    } finally {
      ocupado.current = false
      setGerando(false)
    }
  }

  return (
    <>
      {(mensagem || avisos.length > 0) && (
        <div className="orc-faixa" style={{ flexBasis: '100%', flexDirection: 'column', alignItems: 'stretch' }}>
          {mensagem && (
            <p className="erro" role="alert">
              {mensagem}
            </p>
          )}
          {avisos.map((a) => (
            <p key={a} className="nota">
              {a}
            </p>
          ))}
        </div>
      )}
      <Botao disabled={gerando} onClick={() => void gerar()}>
        Orçamento Word
      </Botao>
    </>
  )
}
