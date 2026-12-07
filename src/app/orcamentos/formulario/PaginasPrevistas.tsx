import { Botao, CampoTexto } from '@/app/ui'
import {
  acrescentarPaginaPrevista,
  alterarPaginaPrevista,
  linhasDePaginasPrevistas,
  removerPaginaPrevista,
  resumoDasPrevistas,
} from '@/domain/orcamento/formularioPrevia'
import { CampoNumero } from './CamposDoBloco'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

/** "Páginas previstas" de um serviço do orçamento prévio (T-59, R2): ainda não recebidas, mas entram no valor. */
export function PaginasPrevistas({ n }: { n: number }) {
  const { estado, alterar } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  if (!it) return null
  const resumo = resumoDasPrevistas(it)

  return (
    <fieldset className="orc-previstas w">
      <legend>
        <b>Páginas previstas</b>{' '}
        <span className="nota">· ainda não recebidas (ex.: assinaturas, notarização, apostila). Entram no valor.</span>
      </legend>
      {linhasDePaginasPrevistas(it).map((linha, j) => (
        // A linha em branco ainda não tem id: a posição é a chave (os campos são controlados pelo estado).
        // biome-ignore lint/suspicious/noArrayIndexKey: manter o foco quando a linha em branco vira dado
        <div key={j} className="orc-prevista">
          <CampoTexto
            rotulo="Descrição"
            value={linha.descricao}
            onChange={(e) => {
              const descricao = e.target.value
              alterar((x, ctx) => alterarPaginaPrevista(x, n, j, { descricao }, ctx))
            }}
          />
          <CampoNumero
            rotulo="Páginas"
            valor={linha.paginas}
            aoMudar={(paginas) => alterar((x, ctx) => alterarPaginaPrevista(x, n, j, { paginas }, ctx))}
          />
          <CampoNumero
            rotulo="Palavras estimadas"
            valor={linha.palavras}
            aoMudar={(palavras) => alterar((x, ctx) => alterarPaginaPrevista(x, n, j, { palavras }, ctx))}
          />
          <Botao
            tamanho="linha"
            aria-label="Remover página prevista"
            onClick={() => alterar((x) => removerPaginaPrevista(x, n, j))}
          >
            ×
          </Botao>
        </div>
      ))}
      <div className="orc-botoes">
        <Botao tamanho="pequeno" onClick={() => alterar((x, ctx) => acrescentarPaginaPrevista(x, n, ctx))}>
          + página prevista
        </Botao>
        {resumo && <span className="nota">{resumo}</span>}
      </div>
    </fieldset>
  )
}
