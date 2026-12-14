import { useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useRef, useState } from 'react'
import { Botao, CaixaMarcar, Etiqueta, Janela, useAviso } from '@/app/ui'
import type { Perfil } from '@/domain/equipe'
import type { BlocoDoResumo } from '@/domain/job/resumo'
import {
  blocoDoJobSemCobranca,
  escolherServicos,
  type JobParaSemCobranca,
  perfilVeJobs,
  ROTULO_CRIAR_SEM_COBRANCA,
  rotuloDoLigado,
} from '@/domain/job/semCobranca'
import type { JobDoResumoSimples } from '@/lib/jobs'
import { criarOrcamentoSemCobranca, useJobsLigados } from '@/lib/semCobranca'

interface Props {
  job: JobDoResumoSimples
  perfil: Perfil | null
  /** Os serviços do job como a janela os mostra (o título de cada um vem daqui). */
  blocos: readonly BlocoDoResumo[]
  /** Ir para outro job (o original ou um trabalho sem cobrança): quem chama decide se pode sair deste agora. */
  aoAbrirJob: (jobId: string) => void
  /** Depois de criar: a aprovação normal do orçamento interno (quem chama abre a ficha do orçamento). */
  aoCriado: (orcamentoId: string) => void
}

/**
 * Trabalho sem cobrança na janela do job e no resumo (T-120, parte C). Devolve duas partes: `bloco` vai dentro da janela
 * de quem chama (a etiqueta "Sem cobrança, do job N", o caminho entre o original e os ligados e o botão "Criar trabalho
 * sem cobrança"); `janela` vai fora dela (a escolha dos serviços; uma janela dentro da outra receberia o Esc e os cliques
 * das duas). `bloco` é nulo quando não há nada a mostrar. As regras estão em `src/domain/job/semCobranca.ts`.
 */
export function useSemCobranca({ job, perfil, blocos, aoAbrirJob, aoCriado }: Props): {
  bloco: ReactNode
  janela: ReactNode
} {
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const ocupado = useRef(false)
  const [aberta, setAberta] = useState(false)
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set())
  const [gravando, setGravando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const jobId = job.job.id
  // Quem não lê jobs (executor) nem chega aqui; a leitura é só para quem vê o job.
  const ligados = useJobsLigados(jobId, job.jobOriginalId, perfilVeJobs(perfil))
  const esteJob: JobParaSemCobranca = {
    id: jobId,
    numero: job.numero,
    jobOriginalId: job.jobOriginalId,
    cancelado: job.job.cancelado_em !== null,
    desfeita: job.job.aprovacao_desfeita_em !== null,
  }
  const {
    rotulo,
    ligados: filhos,
    textoLigados,
    podeCriar,
  } = blocoDoJobSemCobranca({
    job: esteJob,
    jobs: ligados.data,
    perfil,
    orcamentoSemNumero: job.orcamento.numero === null,
  })

  const servicos = job.servicosParaRefazer
  const tituloDe = (id: string) => {
    const b = blocos.find((x) => x.id === id)
    const base = b ? (b.idiomas ? `${b.titulo} · ${b.idiomas}` : b.titulo) : null
    return base ?? servicos.find((s) => s.id === id)?.servico ?? ''
  }
  const escolha = escolherServicos(servicos, [...marcados])
  // O que vai junto com o marcado (o "+ idioma" de origem, a versão dupla) aparece marcado e travado.
  const vaiJunto = new Set(escolha.ok ? escolha.acrescentados : [])

  function fechar() {
    setAberta(false)
    setMarcados(new Set())
    setErro(null)
  }

  function alternar(id: string) {
    setErro(null)
    setMarcados((atual) => {
      const novo = new Set(atual)
      if (!novo.delete(id)) novo.add(id)
      return novo
    })
  }

  async function criar() {
    if (ocupado.current || !escolha.ok) return
    ocupado.current = true
    setGravando(true)
    setErro(null)
    try {
      const criado = await criarOrcamentoSemCobranca(jobId, escolha.ids)
      void qc.invalidateQueries({ queryKey: ['orcamentos'] })
      void qc.invalidateQueries({ queryKey: ['jobs'] })
      avisar('Trabalho sem cobrança criado. Falta aprová-lo.')
      fechar()
      aoCriado(criado.orcamentoId)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível criar o trabalho sem cobrança. Tente de novo.')
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  const temAlgo = rotulo !== null || textoLigados !== null || podeCriar
  // Só o botão, sem nada a avisar: sem a faixa colorida, que pareceria um alerta sem texto.
  const soBotao = rotulo === null && textoLigados === null
  const bloco = temAlgo ? (
    <div className={soBotao ? 'ficha-acoes' : 'orc-faixa'}>
      {rotulo && <Etiqueta tom="mudo">{rotulo}</Etiqueta>}
      {rotulo && job.jobOriginalId && (
        <Botao tamanho="pequeno" onClick={() => aoAbrirJob(job.jobOriginalId as string)}>
          Ver job original
        </Botao>
      )}
      {textoLigados && <span>{textoLigados}</span>}
      {filhos.map((f, i) => (
        <Botao key={f.id} tamanho="pequeno" onClick={() => aoAbrirJob(f.id)}>
          {rotuloDoLigado(i + 1, filhos.length)}
        </Botao>
      ))}
      {!soBotao && <span className="espaco" />}
      {podeCriar && (
        <Botao tamanho="pequeno" onClick={() => setAberta(true)}>
          {ROTULO_CRIAR_SEM_COBRANCA}
        </Botao>
      )}
    </div>
  ) : null

  const janela = aberta ? (
    <Janela aberta aoFechar={fechar} titulo={ROTULO_CRIAR_SEM_COBRANCA}>
      <div className="ficha-campos">
        <fieldset className="ficha-campos" disabled={gravando}>
          <legend>Serviços a refazer</legend>
          {servicos.map((s) => (
            <CaixaMarcar
              key={s.id}
              rotulo={tituloDe(s.id)}
              checked={marcados.has(s.id) || vaiJunto.has(s.id)}
              disabled={vaiJunto.has(s.id)}
              onChange={() => alternar(s.id)}
            />
          ))}
        </fieldset>
        {erro && (
          <p className="erro" role="alert">
            {erro}
          </p>
        )}
        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao onClick={fechar}>Cancelar</Botao>
          <Botao variante="primario" disabled={gravando || !escolha.ok} onClick={() => void criar()}>
            Criar
          </Botao>
        </div>
      </div>
    </Janela>
  ) : null

  return { bloco, janela }
}
