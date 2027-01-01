import { useMemo, useRef, useState } from 'react'
import type { EtapaParaAndamento } from '@/domain/andamento'
import type { Perfil } from '@/domain/equipe'
import { etapaNaAba } from '@/domain/job/alocacao'
import {
  type BlocoDeTj,
  type BlocoParaGravar,
  blocoAlterado,
  blocosDeTj,
  type CatalogoDoTj,
  type ContextoDoBloco,
  conferenciaDoBloco,
  formatarNumeroTj,
  juramentadoDoBloco,
  mudancasDoTj,
  mudarAte,
  mudarDe,
  mudarLivro,
  numerosDoRascunho,
  numerosImpedidos,
  numerosRepetidos,
  podeEditarTj,
  type RascunhoDeTj,
  type RegistroDeTj,
  rascunhosDepoisDaLeitura,
  rascunhosIniciais,
  registrosDoBloco,
  situacaoDoBlocoNaJanela,
  sugestaoDeNumero,
  type TjUsado,
  textoDoTj,
  usadosParaOBloco,
  validarBloco,
} from '@/domain/job/tj'
import { type CatalogoIdiomas, NOME_DO_SERVICO, nomeDoIdioma } from '@/domain/orcamento/item'
import type { JobDoResumo } from '@/lib/jobs'
import { BlocoTj } from './BlocoTj'

interface Entrada {
  job: JobDoResumo
  perfil: Perfil | null
  idiomasDoTj: CatalogoDoTj
  catalogo: CatalogoIdiomas
  /** TJs usados em todos os jobs. */
  usados: readonly TjUsado[]
  /** As etapas como a janela vai deixar gravado (concluídas marcadas incluídas): decidem se já é hora do TJ (R9). */
  etapasDaVista: readonly EtapaParaAndamento[]
  /** As etapas com o executor escolhido agora: quem assina o destino (livro do juramentado, R7). */
  etapasDaTela: readonly EtapaParaAndamento[]
  /** Aba do serviço selecionada (nulo = todos). */
  aba: string | null
}

interface Estado {
  /** O que foi lido: a versão que vai ao banco como "esperado". */
  registros: readonly RegistroDeTj[]
  inicial: ReadonlyMap<string, RascunhoDeTj>
  atual: ReadonlyMap<string, RascunhoDeTj>
}

/**
 * TJ na janela do job (T-75, parte C): os blocos acima das etapas, filtrados pela aba do serviço, o que mudou (para o Esc
 * avisar e o Salvar gravar) e a conferência antes de gravar. Todas as regras estão em `src/domain/job/tj.ts`; aqui só se
 * guarda o que foi digitado e se liga cada campo à função certa. Nada vai ao banco antes do "Salvar" da janela.
 */
export function useTjDaJanela({
  job,
  perfil,
  idiomasDoTj,
  catalogo,
  usados,
  etapasDaVista,
  etapasDaTela,
  aba,
}: Entrada) {
  const blocos = useMemo(() => blocosDeTj(job.itensParaTj, idiomasDoTj), [job.itensParaTj, idiomasDoTj])
  // Instante fixo da abertura: os TJs digitados e ainda não gravados valem como "os mais recentes" nas sugestões.
  const agora = useRef(new Date().toISOString()).current
  const contexto = { jobNumero: job.numero, agora }
  const [estado, setEstado] = useState<Estado>(() => {
    const inicial = rascunhosIniciais(blocos, job.tjs, usados, etapasDaTela, contexto)
    return { registros: job.tjs, inicial, atual: new Map(inicial) }
  })
  // Atualizar depois de gravar roda dentro de um Salvar que já começou: precisa do que está na tela agora.
  const maisRecente = useRef({ usados, etapasDaTela, idiomasDoTj })
  maisRecente.current = { usados, etapasDaTela, idiomasDoTj }

  const podeEditar = podeEditarTj(perfil, {
    cancelado: job.job.cancelado_em !== null,
    aprovacaoDesfeita: job.job.aprovacao_desfeita_em !== null,
  })
  const situacao = (b: BlocoDeTj) => situacaoDoBlocoNaJanela(b, estado.registros, idiomasDoTj, etapasDaVista)
  const tituloDe = (b: BlocoDeTj) => {
    const servico = job.itensParaTj.find((i) => i.item.id === b.itemId)?.item.servico ?? 'juramentada'
    return `Nº do TJ · ${NOME_DO_SERVICO[servico]} (${nomeDoIdioma(catalogo, b.idioma)})`
  }

  /** O que as sugestões e o aviso de repetido veem do bloco: os outros jobs e os outros blocos desta janela. */
  function contextoDoBloco(b: BlocoDeTj): ContextoDoBloco {
    return {
      quantidade: b.quantidade,
      usados: usadosParaOBloco(b, blocos, estado.atual, usados, etapasDaTela, contexto),
      juramentadoId: juramentadoDoBloco(b, etapasDaTela),
      idioma: b.idioma,
    }
  }

  /** T-198: os números digitados no bloco que já estão em outro serviço do mesmo idioma e livro. */
  const impedidosDoBloco = (b: BlocoDeTj, r: RascunhoDeTj, c: ContextoDoBloco) =>
    numerosImpedidos(b, r, estado.registros, c.usados)

  function alterarBloco(b: BlocoDeTj, f: (r: RascunhoDeTj, c: ContextoDoBloco) => RascunhoDeTj) {
    const c = contextoDoBloco(b)
    setEstado((e) => {
      const r = e.atual.get(b.destinoId)
      return r ? { ...e, atual: new Map(e.atual).set(b.destinoId, f(r, c)) } : e
    })
  }

  const alterado = blocos.some((b) => {
    const antes = estado.inicial.get(b.destinoId)
    const depois = estado.atual.get(b.destinoId)
    return !!antes && !!depois && blocoAlterado(antes, depois)
  })

  /**
   * R4, R6 e T-198: o primeiro bloco que não pode ser salvo, com o serviço dele (a janela troca de aba e mostra a causa).
   * Roda antes de a janela gravar qualquer coisa.
   */
  function conferir(): { erro: string; itemId: string } | null {
    if (!podeEditar) return null
    for (const b of blocos) {
      const r = estado.atual.get(b.destinoId)
      if (!r) continue
      const erro = validarBloco(r, b.quantidade) ?? impedidosDoBloco(b, r, contextoDoBloco(b))[0]?.texto
      if (erro) return { erro, itemId: b.itemId }
    }
    return null
  }

  /** Os blocos que mudaram, no formato de `salvar_tj`; lista vazia = nada a gravar. Chame depois de `conferir`. */
  function mudancas(): BlocoParaGravar[] {
    return podeEditar ? mudancasDoTj(blocos, estado.registros, estado.inicial, estado.atual, etapasDaTela) : []
  }

  /** Depois de reler o job: o que ninguém mexeu passa a mostrar o gravado; o que foi digitado continua. */
  function aposLer(lido: JobDoResumo) {
    const { usados: u, etapasDaTela: etapas, idiomasDoTj: idiomas } = maisRecente.current
    const novosBlocos = blocosDeTj(lido.itensParaTj, idiomas)
    const depois = rascunhosIniciais(novosBlocos, lido.tjs, u, etapas, contexto)
    setEstado((e) => ({
      registros: lido.tjs,
      inicial: depois,
      atual: rascunhosDepoisDaLeitura(novosBlocos, e.inicial, e.atual, depois),
    }))
  }

  const aMostrar = blocos.filter((b) => etapaNaAba(b.itemId, aba))
  const conteudo = aMostrar.map((b) => {
    const rascunho = estado.atual.get(b.destinoId)
    if (!rascunho) return null
    const c = contextoDoBloco(b)
    const impedidos = impedidosDoBloco(b, rascunho, c)
    return (
      <BlocoTj
        key={b.destinoId}
        titulo={tituloDe(b)}
        bloco={b}
        naAssinatura={situacao(b) === 'na_assinatura'}
        editavel={podeEditar}
        rascunho={rascunho}
        gravado={textoDoTj(registrosDoBloco(b, estado.registros))}
        conferencia={conferenciaDoBloco(rascunho, b.quantidade)}
        sugestao={sugestaoDeNumero(rascunho, c)}
        impedidos={impedidos}
        // O número que já é recusado não aparece também como aviso.
        repetidos={numerosRepetidos(b, rascunho, c.usados, c.juramentadoId).filter(
          (x) => !impedidos.some((i) => i.numero === x.numero),
        )}
        numeros={numerosDoRascunho(rascunho, b.quantidade)}
        aoMudarDe={(t) => alterarBloco(b, (r, x) => mudarDe(r, t, x))}
        aoMudarAte={(t) => alterarBloco(b, (r) => mudarAte(r, t))}
        aoMudarLivro={(t) => alterarBloco(b, (r) => mudarLivro(r, t))}
        aoUsarSugestao={(n) => alterarBloco(b, (r, x) => mudarDe(r, formatarNumeroTj(n), x))}
      />
    )
  })

  return {
    /** Os blocos de TJ do serviço da aba; nada quando o job não tem TJ. */
    conteudo: conteudo.some((x) => x !== null) ? <>{conteudo}</> : null,
    /** Há algo digitado e não salvo (o Esc avisa). */
    alterado,
    /** Há bloco com campos para preencher agora: aparece o "Salvar" mesmo em job liberado. */
    temCampos: podeEditar && blocos.some((b) => situacao(b) === 'campos'),
    conferir,
    mudancas,
    aposLer,
  }
}
