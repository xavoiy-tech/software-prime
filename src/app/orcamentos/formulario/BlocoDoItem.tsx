import { Fragment } from 'react'
import { Botao, CaixaMarcar } from '@/app/ui'
import { MSG_TIRAR_PELO_JOB } from '@/domain/job/mudancaNoFormulario'
import {
  adicionarParte,
  avisoDoEspelho,
  definirQuantidadeDeApostilas,
  fazerDiretoNoFormulario,
  igualarAOpcao1,
  marcarMesmoArquivo,
  podeAdicionarParte,
  podeIgualarAOpcao1,
  removerBloco,
  trocarTipoDoVideo,
} from '@/domain/orcamento/formulario'
import { opcoesAtivas, podeMesmoArquivo, rotuloDoBloco } from '@/domain/orcamento/item'
import { itemAceitaPaginasPrevistas } from '@/domain/orcamento/previa'
import { type GrupoDoItem, gruposVisiveisDoItem } from '@/domain/orcamento/revelacao'
import {
  CampoDaFormatacao,
  CampoNumero,
  CamposDaEntrega,
  CamposDaLegenda,
  CamposDeIdiomas,
  CamposDePalavras,
  CamposDoVideo,
  DiasDoEvento,
  QuantidadesDaFormatacao,
} from './CamposDoBloco'
import { PaginasPrevistas } from './PaginasPrevistas'
import { useFormularioOrcamento } from './ProvedorDoFormulario'
import { SecaoArquivos } from './SecaoArquivos'

/** Um bloco (serviço) do orçamento, com os grupos de campos revelados em ordem (R15–R26). */
export function BlocoDoItem({ n }: { n: number }) {
  const { estado, alterar, alterarItem, calculo, cadastros, somenteLeitura, registrarCampo, travadas } =
    useFormularioOrcamento()
  const { orc } = estado
  const it = orc.itens[n]
  if (!it) return null
  const itens = calculo.itens
  const comOpcoes = opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)
  const grupos = gruposVisiveisDoItem(orc, n, cadastros.catalogo, { mostrarTudo: somenteLeitura })
  const mesmo = podeMesmoArquivo(itens, n)
  const avisoEspelho = avisoDoEspelho(orc, n)
  const ehVideo = it.servico === 'video' || it.servico === 'transcricao'

  const campo = (g: GrupoDoItem) => {
    switch (g) {
      case 'arquivos':
        // As páginas previstas aparecem onde há a caixa de arquivos (protótipo l. 334).
        return (
          <Fragment key={g}>
            <SecaoArquivos indice={n} />
            {orc.previa && itemAceitaPaginasPrevistas(it.servico) && <PaginasPrevistas n={n} />}
          </Fragment>
        )
      case 'idiomas':
        return <CamposDeIdiomas key={g} n={n} />
      case 'palavras':
        return <CamposDePalavras key={g} n={n} />
      case 'video':
        return <CamposDoVideo key={g} n={n} />
      case 'eventos':
        return <DiasDoEvento key={g} n={n} />
      case 'legenda':
        return <CamposDaLegenda key={g} n={n} />
      case 'formatacao':
        return <CampoDaFormatacao key={g} n={n} />
      case 'quantidadesDaFormatacao':
        return <QuantidadesDaFormatacao key={g} n={n} />
      case 'quantidadeArquivos':
        return (
          <CampoNumero
            key={g}
            rotulo="Qtd. de arquivos *"
            valor={it.quantidadeArquivos}
            aoMudar={(quantidadeArquivos) => alterarItem(n, { quantidadeArquivos })}
            {...registrarCampo({ nome: 'quantidadeArquivos', item: n })}
          />
        )
      case 'apostilas':
        return (
          <CampoNumero
            key={g}
            rotulo="Qtd. de apostilas *"
            valor={it.quantidadeArquivos}
            aoMudar={(q) => alterar((e) => definirQuantidadeDeApostilas(e, n, q))}
            {...registrarCampo({ nome: 'quantidadeArquivos', item: n })}
          />
        )
      case 'entrega':
        return <CamposDaEntrega key={g} n={n} />
    }
  }

  return (
    <section className={mesmo && it.mesmoArquivoAnterior ? 'orc-bloco ligado' : 'orc-bloco'}>
      {mesmo && it.dupla?.etapa !== 2 && (
        <CaixaMarcar
          rotulo="Mesmo arquivo do bloco anterior"
          checked={it.mesmoArquivoAnterior}
          onChange={(e) => {
            const marcado = e.target.checked
            alterar((x) => marcarMesmoArquivo(x, n, marcado))
          }}
        />
      )}
      <header className="orc-bloco-topo">
        <h3>{rotuloDoBloco(itens, n, orc.comOpcoes, orc.opcoesPorServico)}</h3>
        {ehVideo && (
          <span className="orc-botoes">
            {(
              [
                ['video', 'Tradução'],
                ['transcricao', 'Apenas transcrição'],
              ] as const
            ).map(([tipo, rotulo]) => (
              <Botao
                key={tipo}
                tamanho="pequeno"
                variante={it.servico === tipo ? 'primario' : 'neutro'}
                aria-pressed={it.servico === tipo}
                onClick={() => alterar((e, ctx) => trocarTipoDoVideo(e, n, tipo, ctx))}
              >
                {rotulo}
              </Botao>
            ))}
          </span>
        )}
        <span className="espaco" />
        {comOpcoes && !orc.opcoesMesmosArquivos && podeIgualarAOpcao1(orc.itens, n) && (
          <Botao
            tamanho="pequeno"
            title="Copia idiomas, arquivos, palavras e formatação da opção 1"
            onClick={() => alterar((e, ctx) => igualarAOpcao1(e, n, ctx))}
          >
            Igualar à opção 1
          </Botao>
        )}
        {it.dupla?.etapa === 1 && (
          <Botao
            tamanho="pequeno"
            title="Juntar as duas etapas num serviço só, com o par direto"
            onClick={() => alterar((e) => fazerDiretoNoFormulario(e, n))}
          >
            Fazer direto (sem passar pelo português)
          </Botao>
        )}
        {podeAdicionarParte(orc, n) && (
          <Botao
            tamanho="pequeno"
            title="Outra parte do material, com outro idioma de origem"
            onClick={() => alterar((e, ctx) => adicionarParte(e, n, ctx))}
          >
            + outra parte
          </Botao>
        )}
        <Botao
          tamanho="pequeno"
          aria-label="Remover este bloco"
          disabled={travadas?.has(orc.itens[n].id)}
          title={travadas?.has(orc.itens[n].id) ? MSG_TIRAR_PELO_JOB : undefined}
          onClick={() => alterar((e) => removerBloco(e, n))}
        >
          ×
        </Botao>
      </header>
      {avisoEspelho && (
        <p className="aviso-texto" role="status">
          {avisoEspelho}
        </p>
      )}
      <div className="orc-grade">{grupos.map(campo)}</div>
    </section>
  )
}
