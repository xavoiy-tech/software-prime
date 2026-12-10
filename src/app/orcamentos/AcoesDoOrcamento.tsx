import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Botao, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import { acoesDoOrcamentoInterno } from '@/domain/job/semCobranca'
import type { StatusCalculado } from '@/domain/orcamento/status'
import {
  type AcaoDoOrcamento,
  acoesDoOrcamento,
  confirmacaoDaAcao,
  MOTIVOS_AO_ARQUIVAR,
  type MotivoArquivamento,
  ROTULO_DA_ACAO_DO_ORCAMENTO,
  ROTULO_DO_MOTIVO,
  TEMPO_DO_DESCARTE_ARMADO_MS,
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
  /** Orçamento interno do trabalho sem cobrança (T-120): só "Descartar"; nunca é enviado nem arquivado. */
  soDescartar?: boolean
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
export function AcoesDoOrcamento({
  orcamentoId,
  atualizadoEm,
  status,
  soDescartar = false,
  perfil,
  aoConcluir,
  aoConflito,
}: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [arquivando, setArquivando] = useState(false)
  // "Enviado" pede confirmação que diz o que acontece (T-150).
  const [confirmandoEnvio, setConfirmandoEnvio] = useState(false)
  const [motivo, setMotivo] = useState<Exclude<MotivoArquivamento, 'descartado'> | null>(null)
  // Quando o "Descartar" foi armado (pede confirmação); desarma sozinho, ao perder o foco e ao dar erro.
  const [armadoEm, setArmadoEm] = useState<number | null>(null)
  const confirmaDescarte = armadoEm !== null
  useEffect(() => {
    if (armadoEm === null) return
    const t = setTimeout(() => setArmadoEm(null), TEMPO_DO_DESCARTE_ARMADO_MS)
    return () => clearTimeout(t)
  }, [armadoEm])

  const todas = acoesDoOrcamento(status, perfil)
  const acoes = soDescartar ? acoesDoOrcamentoInterno(todas) : todas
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
      setArmadoEm(null)
      const mensagem = e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.'
      if (e instanceof ErroDoOrcamento && e.alteradoPorOutraPessoa) aoConflito(mensagem)
      else setErro(mensagem)
    } finally {
      ocupado.current = false
      setGravando(false)
      setConfirmandoEnvio(false)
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
      {confirmandoEnvio && (
        <fieldset className="orc-faixa" disabled={gravando} style={{ flexBasis: '100%' }}>
          <legend className="so-leitor">Confirmar o envio</legend>
          <p style={{ margin: 0 }}>{confirmacaoDaAcao('enviado')?.pergunta}</p>
          <span className="espaco" />
          <Botao tamanho="pequeno" onClick={() => setConfirmandoEnvio(false)}>
            Cancelar
          </Botao>
          <Botao tamanho="pequeno" variante="primario" onClick={() => void executar('enviado')}>
            {confirmacaoDaAcao('enviado')?.botao}
          </Botao>
        </fieldset>
      )}
      {acoes.map((a) => {
        if (a === 'arquivar')
          return (
            <Botao
              key={a}
              variante="perigo"
              disabled={gravando || arquivando}
              onClick={() => {
                setConfirmandoEnvio(false)
                setArquivando(true)
              }}
            >
              {ROTULO_DA_ACAO_DO_ORCAMENTO[a]}
            </Botao>
          )
        if (a === 'descartar')
          return (
            <fieldset
              key={a}
              style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'inline-flex', gap: 'inherit' }}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArmadoEm(null)
              }}
            >
              <legend className="so-leitor">Descartar orçamento</legend>
              <Botao
                variante={confirmaDescarte ? 'perigo' : 'neutro'}
                disabled={gravando}
                onClick={() => {
                  if (!confirmaDescarte) {
                    setArmadoEm(Date.now())
                    return
                  }
                  void executar('descartar')
                }}
              >
                {confirmaDescarte ? 'Confirmar: descartar este orçamento' : ROTULO_DA_ACAO_DO_ORCAMENTO[a]}
              </Botao>
              {confirmaDescarte && <Botao onClick={() => setArmadoEm(null)}>Cancelar</Botao>}
            </fieldset>
          )
        return (
          <Botao
            key={a}
            variante={a === 'enviado' ? 'primario' : 'neutro'}
            disabled={gravando || (a === 'enviado' && confirmandoEnvio)}
            onClick={() => {
              if (!confirmacaoDaAcao(a)) return void executar(a)
              setArquivando(false)
              setMotivo(null)
              setConfirmandoEnvio(true)
            }}
          >
            {ROTULO_DA_ACAO_DO_ORCAMENTO[a]}
          </Botao>
        )
      })}
    </>
  )
}
