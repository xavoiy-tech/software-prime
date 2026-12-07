import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import type { StatusCalculado } from '@/domain/orcamento/status'
import {
  type AcaoDoOrcamento,
  acoesDoOrcamento,
  MOTIVOS_AO_ARQUIVAR,
  type MotivoArquivamento,
  ROTULO_DA_ACAO_DO_ORCAMENTO,
  ROTULO_DO_MOTIVO,
} from '@/domain/orcamento/transicoes'
import {
  arquivarOrcamento,
  descartarOrcamento,
  ErroDoOrcamento,
  marcarEnviado,
  reabrirOrcamento,
} from '@/lib/orcamentoFuncoes'

interface Props {
  orcamentoId: string
  /** O `atualizado_em` lido ao abrir: se outra pessoa mexeu depois, o banco recusa. */
  atualizadoEm: string | null
  status: StatusCalculado
  perfil: Perfil | null
  /** Depois de dar certo: a janela recarrega o orçamento (nova versão e novo status). */
  aoConcluir: () => void
  /** Outra pessoa alterou antes: a janela oferece recarregar. */
  aoConflito: (mensagem: string) => void
}

const AVISO_DA_ACAO: Record<AcaoDoOrcamento, string> = {
  enviado: 'Orçamento marcado como enviado',
  arquivar: 'Orçamento arquivado',
  reabrir: 'Orçamento reaberto',
  descartar: 'Orçamento descartado',
}

/**
 * Botões "Enviado", "Arquivar" (com o motivo), "Reabrir" e "Descartar" do orçamento salvo (N-26). Só chama as
 * funções do banco; quais botões aparecem vem do domínio, e o banco confere perfil e situação de novo.
 */
export function AcoesDoOrcamento({ orcamentoId, atualizadoEm, status, perfil, aoConcluir, aoConflito }: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [arquivando, setArquivando] = useState(false)
  const [motivo, setMotivo] = useState<Exclude<MotivoArquivamento, 'descartado'> | null>(null)
  const [confirmaDescarte, setConfirmaDescarte] = useState(false)

  const acoes = acoesDoOrcamento(status, perfil)
  if (acoes.length === 0) return null

  async function executar(acao: AcaoDoOrcamento) {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      if (acao === 'enviado') await marcarEnviado(orcamentoId, atualizadoEm)
      else if (acao === 'arquivar') {
        if (!motivo) return
        await arquivarOrcamento(orcamentoId, motivo, atualizadoEm)
      } else if (acao === 'reabrir') await reabrirOrcamento(orcamentoId, atualizadoEm)
      else await descartarOrcamento(orcamentoId, atualizadoEm)
      void qc.invalidateQueries({ queryKey: ['orcamentos'] })
      avisar(AVISO_DA_ACAO[acao])
      aoConcluir()
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.'
      if (e instanceof ErroDoOrcamento && e.alteradoPorOutraPessoa) aoConflito(mensagem)
      else setErro(mensagem)
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <>
      {arquivando && (
        <fieldset className="orc-faixa" disabled={gravando} style={{ flexBasis: '100%' }}>
          <legend className="so-leitor">Motivo do arquivamento</legend>
          <div>
            <p>Por que arquivar?</p>
            {MOTIVOS_AO_ARQUIVAR.map((m) => (
              <label key={m} style={{ display: 'block' }}>
                <input
                  type="radio"
                  name="motivo-arquivamento"
                  checked={motivo === m}
                  onChange={() => setMotivo(m as Exclude<MotivoArquivamento, 'descartado'>)}
                />{' '}
                {ROTULO_DO_MOTIVO[m]}
              </label>
            ))}
          </div>
          <span className="espaco" />
          <Botao
            tamanho="pequeno"
            onClick={() => {
              setArquivando(false)
              setMotivo(null)
            }}
          >
            Cancelar
          </Botao>
          <Botao tamanho="pequeno" variante="perigo" disabled={!motivo} onClick={() => void executar('arquivar')}>
            Arquivar
          </Botao>
        </fieldset>
      )}
      {erro && (
        <p className="erro" role="alert" style={{ flexBasis: '100%' }}>
          {erro}
        </p>
      )}
      {acoes.map((a) => {
        if (a === 'arquivar')
          return (
            <Botao key={a} variante="perigo" disabled={gravando || arquivando} onClick={() => setArquivando(true)}>
              {ROTULO_DA_ACAO_DO_ORCAMENTO[a]}
            </Botao>
          )
        if (a === 'descartar')
          return (
            <Botao
              key={a}
              variante={confirmaDescarte ? 'perigo' : 'neutro'}
              disabled={gravando}
              onClick={() => {
                if (!confirmaDescarte) {
                  setConfirmaDescarte(true)
                  return
                }
                void executar('descartar')
              }}
            >
              {confirmaDescarte ? 'Confirmar: descartar este orçamento' : ROTULO_DA_ACAO_DO_ORCAMENTO[a]}
            </Botao>
          )
        return (
          <Botao
            key={a}
            variante={a === 'enviado' ? 'primario' : 'neutro'}
            disabled={gravando}
            onClick={() => void executar(a)}
          >
            {ROTULO_DA_ACAO_DO_ORCAMENTO[a]}
          </Botao>
        )
      })}
    </>
  )
}
