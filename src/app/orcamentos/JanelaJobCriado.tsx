import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Botao, CampoAreaTexto, Janela, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import {
  type DadosDoJobCriado,
  observacaoParaEnviar,
  podeAlocarAgora,
  podeConfirmar,
  type Resposta,
} from '@/domain/job/jobCriado'
import { confirmarJobCriado, desfazerAprovacao, type JobCriado } from '@/lib/aprovacao'
import { copiarTexto } from './formulario/useGravarOrcamento'

interface Props {
  job: JobCriado
  dados: DadosDoJobCriado
  perfil: Perfil | null
  /** Janela fechada (confirmada ou depois de cancelar a aprovação). */
  aoEncerrar: () => void
  /** A aprovação foi cancelada: a tela recarrega o orçamento (volta a poder ser editado e aprovado). */
  aoDesfazer: () => void
  /**
   * Ponto de extensão da T-70 (alocação): "Alocar agora" só aparece, para a coordenação, quando a tela de
   * alocação existir e passar esta função. Chamada depois de gravar as confirmações.
   */
  aoAlocarAgora?: (job: JobCriado) => void
  /**
   * Janela reaberta pelo resumo do job (T-69): o "Fechar" do topo sai sem gravar. Logo depois de aprovar não é
   * passada, e a janela só se fecha respondendo ou cancelando a aprovação.
   */
  aoAdiar?: () => void
}

function Pergunta({
  texto,
  valor,
  aoEscolher,
}: {
  texto: string
  valor: Resposta
  aoEscolher: (v: 'sim' | 'nao') => void
}) {
  return (
    <fieldset className="orc-faixa">
      <legend className="so-leitor">{texto}</legend>
      <span>{texto}</span>
      <span className="espaco" />
      <Botao
        tamanho="pequeno"
        variante={valor === 'sim' ? 'primario' : 'neutro'}
        aria-pressed={valor === 'sim'}
        onClick={() => aoEscolher('sim')}
      >
        Sim
      </Botao>
      <Botao
        tamanho="pequeno"
        variante={valor === 'nao' ? 'primario' : 'neutro'}
        aria-pressed={valor === 'nao'}
        onClick={() => aoEscolher('nao')}
      >
        Não
      </Botao>
    </fieldset>
  )
}

/**
 * Janela "Job N criado" (T-65, N-33): pasta, arquivos ORG, as duas perguntas, as observações (já preenchidas) e
 * "Cancelar aprovação". Só se fecha com os dois "Sim" (ou cancelando a aprovação), como no protótipo.
 */
export function JanelaJobCriado({ job, dados, perfil, aoEncerrar, aoDesfazer, aoAlocarAgora, aoAdiar }: Props) {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [renomeados, setRenomeados] = useState<Resposta>(null)
  const [transferida, setTransferida] = useState<Resposta>(null)
  const [obs, setObs] = useState(dados.obs)
  const [obsFat, setObsFat] = useState(dados.obsFaturamento)
  const [confirmaCancelar, setConfirmaCancelar] = useState(false)
  const pronto = podeConfirmar(renomeados, transferida)

  function atualizarTelas() {
    void qc.invalidateQueries({ queryKey: ['orcamentos'] })
    void qc.invalidateQueries({ queryKey: ['jobs'] })
    void qc.invalidateQueries({ queryKey: ['avisos'] })
  }

  async function copiar(texto: string, aviso: string) {
    avisar((await copiarTexto(texto)) ? aviso : 'Não foi possível copiar.')
  }

  async function confirmar(alocar: boolean) {
    if (ocupado.current) return
    if (!pronto) {
      setErro('Responda "Sim" às duas perguntas para fechar.')
      return
    }
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      await confirmarJobCriado(job.jobId, observacaoParaEnviar(obs), observacaoParaEnviar(obsFat))
      atualizarTelas()
      avisar(`Job ${job.numero} salvo`)
      aoEncerrar()
      if (alocar) aoAlocarAgora?.(job)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível salvar. Tente de novo.')
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  async function cancelarAprovacao() {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      await desfazerAprovacao(job.jobId)
      atualizarTelas()
      avisar('Aprovação cancelada: o orçamento voltou para a lista e o número do job foi liberado.')
      aoDesfazer()
    } catch (e) {
      setConfirmaCancelar(false)
      setErro(e instanceof Error ? e.message : 'Não foi possível cancelar a aprovação. Tente de novo.')
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  return (
    <Janela
      aberta
      titulo={`Job ${job.numero} criado`}
      // Logo após aprovar, o "Fechar" do topo não pula as perguntas: o job só se fecha pelo botão do rodapé.
      aoFechar={() => {
        if (!aoAdiar) setErro('Para fechar, responda "Sim" às duas perguntas ou cancele a aprovação.')
        else if (!ocupado.current) aoAdiar()
      }}
    >
      <fieldset disabled={gravando} className="ficha-campos">
        <p>Nome da pasta para “Jobs em andamento”:</p>
        <div className="orc-faixa">
          <b>{dados.pasta}</b>
          <span className="espaco" />
          <Botao tamanho="pequeno" onClick={() => void copiar(dados.pasta, 'Nome da pasta copiado')}>
            Copiar
          </Botao>
        </div>

        {dados.nomesOrg.length > 0 && (
          <div>
            <div className="orc-faixa">
              <b>Arquivos do cliente (ORG)</b>
              <span className="espaco" />
              <Botao tamanho="pequeno" onClick={() => void copiar(dados.nomesOrg.join('\n'), 'Nomes copiados')}>
                Copiar nomes novos
              </Botao>
            </div>
            <p className="nota">
              {dados.nomesOrg.map((n) => (
                <span key={n}>
                  {n}
                  <br />
                </span>
              ))}
            </p>
          </div>
        )}

        <Pergunta texto="Arquivos renomeados?" valor={renomeados} aoEscolher={setRenomeados} />
        <Pergunta texto="Pasta transferida para “Jobs em andamento”?" valor={transferida} aoEscolher={setTransferida} />

        <CampoAreaTexto
          rotulo="Observações para a execução"
          rows={3}
          value={obs}
          onChange={(e) => setObs(e.target.value)}
        />
        <CampoAreaTexto
          rotulo="Informações para o financeiro"
          rows={2}
          value={obsFat}
          onChange={(e) => setObsFat(e.target.value)}
        />
      </fieldset>

      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}

      <div className="ficha-acoes">
        {confirmaCancelar ? (
          <>
            <span className="nota">O orçamento volta para a lista e o número do job é liberado.</span>
            <Botao variante="perigo" disabled={gravando} onClick={() => void cancelarAprovacao()}>
              Confirmar: cancelar aprovação
            </Botao>
            <Botao disabled={gravando} onClick={() => setConfirmaCancelar(false)}>
              Voltar
            </Botao>
          </>
        ) : (
          <Botao variante="perigo" disabled={gravando} onClick={() => setConfirmaCancelar(true)}>
            Cancelar aprovação
          </Botao>
        )}
        <span className="espaco" />
        {aoAlocarAgora && podeAlocarAgora(perfil) && (
          <Botao disabled={gravando || !pronto} onClick={() => void confirmar(true)}>
            Alocar agora
          </Botao>
        )}
        <Botao variante="primario" disabled={gravando || !pronto} onClick={() => void confirmar(false)}>
          Fechar
        </Botao>
      </div>
    </Janela>
  )
}
