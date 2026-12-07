import { Autocompletar, Botao, CampoValor } from '@/app/ui'
import { simboloMoeda } from '@/domain/dinheiro'
import { adicionarInterprete, mudarInterprete, removerInterprete } from '@/domain/orcamento/formularioValores'
import type { InterpreteGravavel } from '@/domain/orcamento/gravacao'
import { avisoDoNome, fornecedorDigitado, fornecedoresDoAlvo } from '@/domain/orcamento/valoresDaTela'
import { useFornecedoresDoOrcamento } from '@/lib/valoresDoOrcamento'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

const SEM_INTERPRETE: InterpreteGravavel = { id: 'novo', pessoaId: null, pessoaNome: null, valor: null }

/** Lista de intérpretes da Interpretação: nome (lista ao clicar) e valor de cada um; o primeiro nunca sai (V12). */
export function Interpretes({ n, k }: { n: number; k: number }) {
  const { estado, alterar, cadastros, somenteLeitura, registrarCampo } = useFormularioOrcamento()
  const { externos } = useFornecedoresDoOrcamento()
  const it = estado.orc.itens[n]
  const c = it?.destinos[k]?.cotacao ?? null
  if (!it) return null
  const lista = c?.interpretes.length ? c.interpretes : [SEM_INTERPRETE]
  const equipe = cadastros.pessoas.filter((p) => p.tipo === 'INT')
  const moeda = c?.fornecedorMoeda ?? estado.orc.moeda

  return (
    <div className="orc-interpretes">
      {lista.map((p, j) => {
        const aviso = avisoDoNome(fornecedorDigitado(p.pessoaNome ?? '', externos, equipe))
        return (
          <div key={p.id} className="orc-interprete">
            <div className="orc-linha">
              <div className="orc-foco">
                <Autocompletar
                  rotulo={`Intérprete ${j + 1}`}
                  opcoes={fornecedoresDoAlvo(externos, it, k, p.pessoaId)}
                  valor={p.pessoaId ?? p.pessoaNome ?? ''}
                  abrirAoClicar
                  permitirLivre
                  aoMudar={(v, opcao) => {
                    alterar((e, ctx) =>
                      mudarInterprete(e, n, k, j, { pessoa: opcao ? { id: opcao.valor } : { nome: v } }, externos, ctx),
                    )
                  }}
                />
              </div>
              <CampoValor
                rotulo={`Valor (${simboloMoeda(moeda)})`}
                centavos={p.valor}
                aoMudar={(centavos, valido) => {
                  if (valido) alterar((e, ctx) => mudarInterprete(e, n, k, j, { valor: centavos }, externos, ctx))
                }}
                {...(j === 0 ? registrarCampo({ nome: 'cotacao', item: n, alvo: k }) : {})}
              />
              {j > 0 && !somenteLeitura && (
                <Botao
                  tamanho="linha"
                  aria-label={`Remover o intérprete ${j + 1}`}
                  onClick={() => alterar((e, ctx) => removerInterprete(e, n, k, j, ctx))}
                >
                  ×
                </Botao>
              )}
            </div>
            {aviso && <p className="nota">{aviso}</p>}
          </div>
        )
      })}
      {!somenteLeitura && (
        <span className="orc-botoes">
          <Botao tamanho="pequeno" onClick={() => alterar((e, ctx) => adicionarInterprete(e, n, k, ctx))}>
            + intérprete
          </Botao>
        </span>
      )}
    </div>
  )
}
