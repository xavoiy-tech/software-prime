import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Botao, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { estadoDoBotaoWord, PREFIXO_DA_FALTA_DO_WORD } from '@/domain/orcamento/botaoWord'
import { type AvisoDoDocumento, textoDoAvisoDoWord } from '@/domain/orcamento/conteudoWord'
import type { CampoDaFalta } from '@/domain/orcamento/validacao'
import {
  contextoDoFormulario,
  type EntradaDoWordDoFormulario,
  type FormatoDoDocumento,
  modeloDoFormulario,
  type PedidoDoWordDoFormulario,
  wordDoFormulario,
} from '@/domain/orcamento/wordDoFormulario'
import { useAssinaturas, useConfiguracaoEmpresa, usePixDosConsultores } from '@/lib/configuracao'
import { usePessoas } from '@/lib/equipe'
import { registrarErro } from '@/lib/erros'
import { useModelosWord } from '@/lib/modelosWord'
import { ErroDoPdf, FALHA_AO_GERAR_PDF } from '@/lib/pdf/erros'
import { ErroDoWord, FALHA_AO_GERAR } from '@/lib/word/erros'
import { botaoDaSaidaVisivel, criarSaida } from './saidaDoOrcamento'

/** O PDF usa o cabeçalho do modelo de Word: sem modelo, nenhum dos dois é gerado (T-67, R4). */
export const MODELO_NAO_ENVIADO = 'O modelo de Word ainda não foi enviado. A coordenação envia em Configurações.'

export interface PropsDoBotaoDocumento {
  perfil: Perfil | null
  temJob: boolean
  /**
   * Sem os cadastros do Word, que o botão lê: reflete o orçamento como está. `recalcular` (depois de salvar) pede o
   * cálculo refeito do estado de agora, não o da última tela desenhada.
   */
  entrada: (recalcular: boolean) => Omit<EntradaDoWordDoFormulario, 'cadastros'> & {
    cadastros: Omit<EntradaDoWordDoFormulario['cadastros'], 'pessoas' | 'assinaturas' | 'pix' | 'pixDosConsultores'>
    padroes: { padraoApostila: number | null; padraoReconhecimento: number | null }
  }
  /** Leva a tela ao campo que falta. */
  aoFaltar: (campo: CampoDaFalta) => void
  /** T-136: o orçamento é novo ou tem alteração não gravada; o clique salva antes de gerar (sem fechar a janela). */
  precisaSalvar: boolean
  /** Salva sem fechar a janela; devolve se gravou (se não, a tela já mostra o motivo e nada é gerado). */
  salvarAntes: () => Promise<boolean>
  /** Gravando (por este ou por outro botão): o clique espera. */
  gravando: boolean
}

interface Formato {
  rotulo: string
  sucesso: string
  falha: string
  /** Carrega o código da geração só no clique. */
  gerar: (
    qc: ReturnType<typeof useQueryClient>,
    pedido: PedidoDoWordDoFormulario & { orcamentoId: string; modeloPath: string },
  ) => Promise<AvisoDoDocumento[]>
  ehErroComTexto: (erro: unknown) => boolean
}

const FORMATOS: Record<FormatoDoDocumento, Formato> = {
  docx: {
    rotulo: 'Orçamento Word',
    sucesso: 'Orçamento em Word gerado',
    falha: FALHA_AO_GERAR,
    gerar: async (qc, p) => (await import('@/lib/word/gerarWord')).gerarWord(qc, p),
    ehErroComTexto: (e) => e instanceof ErroDoWord,
  },
  pdf: {
    rotulo: 'Orçamento PDF',
    sucesso: 'Orçamento em PDF gerado',
    falha: FALHA_AO_GERAR_PDF,
    gerar: async (qc, p) => (await import('@/lib/pdf/gerarPdf')).gerarPdf(qc, p),
    ehErroComTexto: (e) => e instanceof ErroDoPdf,
  },
}

/**
 * Botões "Orçamento Word" (N-34, T-66 R14) e "Orçamento PDF" (N-35, T-67 R4): baixam o documento no modelo do
 * consultor. Quando aparecem, o que falta e o conteúdo vêm do domínio (os mesmos para os dois); aqui só se lê o que
 * o documento precisa e se chama a geração (carregada só no clique).
 */
export function BotaoDocumento({
  formato,
  perfil,
  temJob,
  entrada,
  aoFaltar,
  precisaSalvar,
  salvarAntes,
  gravando,
}: PropsDoBotaoDocumento & { formato: FormatoDoDocumento }) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const pessoas = usePessoas()
  const assinaturas = useAssinaturas()
  const pixDosConsultores = usePixDosConsultores()
  const config = useConfiguracaoEmpresa()
  const modelos = useModelosWord()
  const [saida] = useState(criarSaida)
  const [gerando, setGerando] = useState(false)
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [avisos, setAvisos] = useState<string[]>([])
  const f = FORMATOS[formato]

  const pronto = !!pessoas.data && !!assinaturas.data && !!pixDosConsultores.data && !!config.data && !!modelos.data
  if (!pronto) return null

  function montar(recalcular: boolean) {
    const e = entrada(recalcular)
    const cadastros = {
      ...e.cadastros,
      pessoas: pessoas.data ?? [],
      assinaturas: assinaturas.data ?? [],
      pix: { chave: config.data?.chavePix ?? null, tipo: config.data?.tipoChavePix ?? null },
      pixDosConsultores: pixDosConsultores.data ?? [],
    }
    return { ...e, cadastros }
  }

  type Montado = ReturnType<typeof montar>
  const avaliar = (e: Montado) =>
    estadoDoBotaoWord({
      perfil,
      temJob,
      orcamento: e.calculo.paraValidar,
      contexto: contextoDoFormulario(e.calculo, e.catalogo, e.padroes),
      modelo: modeloDoFormulario(e),
    })

  // Aparece só quando não falta nada (T-136): antes de salvar também, se o orçamento já está completo. A faixa de
  // mensagens fica mesmo se o botão sumir (ex.: o cliente recém-criado ainda não está na lista da tela).
  const visivel = avaliar(montar(false)).tipo === 'pode-gerar'

  /** O que acontece depois do salvamento (T-136): confere de novo, monta o pedido e gera. */
  async function gerarDoGravado(e: Montado) {
    const estado = avaliar(e)
    if (estado.tipo === 'oculto') return
    if (estado.tipo === 'falta') {
      setMensagem(`${PREFIXO_DA_FALTA_DO_WORD}${estado.falta.mensagem}`)
      aoFaltar(estado.falta.campo)
      return
    }
    const r = wordDoFormulario(e, formato)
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
    const naGeracao = await f.gerar(qc, { orcamentoId, ...r.pedido, modeloPath: arquivo })
    avisar(f.sucesso)
    setAvisos([...r.pedido.conteudo.avisos, ...naGeracao].map((a) => textoDoAvisoDoWord(a, r.pedido.conteudo, formato)))
  }

  async function gerar() {
    if (gerando) return
    setMensagem(null)
    setAvisos([])
    setGerando(true)
    try {
      // O documento sai do orçamento gravado, com o número real; a janela continua aberta.
      await saida.executar({ precisaSalvar, salvarAntes, montar, gerar: gerarDoGravado })
    } catch (erro) {
      // O motivo original, quando houver, é o que ajuda a corrigir (T-10).
      registrarErro((erro as Error).cause ?? erro, 'gravacao')
      setMensagem(f.ehErroComTexto(erro) ? (erro as Error).message : f.falha)
    } finally {
      setGerando(false)
    }
  }

  if (!visivel && !gerando && !mensagem && avisos.length === 0) return null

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
      {botaoDaSaidaVisivel({ podeGerar: visivel, emAndamento: gerando }) && (
        <Botao disabled={gerando || gravando} onClick={() => void gerar()}>
          {f.rotulo}
        </Botao>
      )}
    </>
  )
}
