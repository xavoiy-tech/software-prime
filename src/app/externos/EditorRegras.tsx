import { Botao, CampoSelecao, CampoTexto } from '@/app/ui'
import { MOEDAS, type Moeda, opcoesDeMoeda, simboloMoeda } from '@/domain/dinheiro'
import {
  chaveServico,
  type LinhaRegra,
  novaLinhaRegra,
  OPCOES_SERVICO,
  ROTULO_UNIDADE,
  rotuloServico,
  UNIDADES_REGRA,
  type UnidadeRegra,
} from '@/domain/regrasCobranca'

interface Props {
  linhas: LinhaRegra[]
  aoMudar: (linhas: LinhaRegra[]) => void
  /** Sigla da etapa → nome, para o serviço de uma regra importada com outra etapa. */
  nomesEtapas: Record<string, string>
  /** Mensagens de leitura das linhas (índice → mensagem), mostradas abaixo do campo com problema. */
  erros?: string[]
}

const OPCOES_UNIDADE = UNIDADES_REGRA.map((u) => ({ valor: u, rotulo: ROTULO_UNIDADE[u] }))
const OPCOES_MOEDA = opcoesDeMoeda(MOEDAS)

/** "Valores que cobra": uma linha por serviço. A conversão do que se digita é regra de domínio (linhaParaRegra). */
export function EditorRegras({ linhas, aoMudar, nomesEtapas, erros = [] }: Props) {
  function alterar(i: number, mudanca: Partial<LinhaRegra>) {
    aoMudar(linhas.map((l, k) => (k === i ? { ...l, ...mudanca } : l)))
  }

  function trocarServico(i: number, chave: string) {
    const opcao = OPCOES_SERVICO.find((o) => o.chave === chave)
    if (opcao) alterar(i, { etapa: opcao.etapa, direcao: opcao.direcao })
  }

  function trocarUnidade(i: number, unidade: UnidadeRegra) {
    // O que só vale em outra unidade fica guardado na linha, mas não é gravado (linhaParaRegra).
    alterar(i, { unidade })
  }

  return (
    <div className="regras">
      {linhas.length === 0 && <p className="nota">Sem valores cadastrados: o custo é informado a cada job.</p>}
      {linhas.map((l, i) => {
        const chave = chaveServico(l)
        const conhecido = OPCOES_SERVICO.some((o) => o.chave === chave)
        const opcoesServico = [
          ...(conhecido ? [] : [{ valor: chave, rotulo: rotuloServico(l, nomesEtapas) }]),
          ...OPCOES_SERVICO.map((o) => ({ valor: o.chave, rotulo: o.rotulo })),
        ]
        const rotuloValor = `Valor (${simboloMoeda(l.moeda)})`
        return (
          <div className="regra" key={l.id ?? `nova-${i}`}>
            <CampoSelecao
              rotulo="Serviço"
              opcoes={opcoesServico}
              value={chave}
              onChange={(e) => trocarServico(i, e.target.value)}
            />
            <CampoSelecao
              rotulo="Como cobra"
              opcoes={OPCOES_UNIDADE}
              value={l.unidade}
              onChange={(e) => trocarUnidade(i, e.target.value as UnidadeRegra)}
            />
            {l.unidade !== 'manual' && (
              <CampoSelecao
                rotulo="Moeda"
                opcoes={OPCOES_MOEDA}
                value={l.moeda}
                onChange={(e) => alterar(i, { moeda: e.target.value as Moeda })}
              />
            )}
            {l.unidade !== 'manual' && l.unidade !== 'pagina' && (
              <CampoTexto
                rotulo={rotuloValor}
                inputMode="decimal"
                className="num"
                value={l.valor}
                onChange={(e) => alterar(i, { valor: e.target.value })}
              />
            )}
            {l.unidade === 'pagina' && (
              <>
                <CampoTexto
                  rotulo="Faixas"
                  largura="dupla"
                  value={l.faixas}
                  onChange={(e) => alterar(i, { faixas: e.target.value })}
                />
                <CampoTexto
                  rotulo="Faixas (físico)"
                  largura="dupla"
                  value={l.faixasFisico}
                  onChange={(e) => alterar(i, { faixasFisico: e.target.value })}
                />
                <CampoTexto
                  rotulo={`${rotuloValor} por página, sem faixas`}
                  inputMode="decimal"
                  className="num"
                  value={l.valor}
                  onChange={(e) => alterar(i, { valor: e.target.value })}
                />
              </>
            )}
            <Botao
              tamanho="pequeno"
              aria-label="Remover valor"
              onClick={() => aoMudar(linhas.filter((_, k) => k !== i))}
            >
              ×
            </Botao>
          </div>
        )
      })}
      {erros.map((m) => (
        <p key={m} className="erro">
          {m}
        </p>
      ))}
      <div>
        <Botao tamanho="pequeno" onClick={() => aoMudar([...linhas, novaLinhaRegra()])}>
          + Valor
        </Botao>
      </div>
    </div>
  )
}
