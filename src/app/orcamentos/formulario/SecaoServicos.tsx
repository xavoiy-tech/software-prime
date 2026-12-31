import { Botao, CaixaMarcar } from '@/app/ui'
import {
  grupoDoServico,
  ligarOpcoes,
  marcarServico,
  opcoesComMesmosArquivos,
  quantidadeDeBlocos,
  ROTULO_DO_SERVICO_DA_TELA,
  responderMesmoServico,
  SERVICOS_DA_TELA,
  servicoMarcado,
} from '@/domain/orcamento/formulario'
import { opcoesAtivas } from '@/domain/orcamento/item'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

function SimNao({
  rotulo,
  valor,
  aoEscolher,
  simDesligado = false,
  naoDesligado = false,
}: {
  rotulo: string
  valor: boolean | null
  aoEscolher: (sim: boolean) => void
  simDesligado?: boolean
  naoDesligado?: boolean
}) {
  return (
    <fieldset className="orc-pergunta">
      <legend>{rotulo}</legend>
      <span className="orc-botoes">
        <Botao
          tamanho="pequeno"
          variante={valor === true ? 'primario' : 'neutro'}
          aria-pressed={valor === true}
          disabled={simDesligado}
          onClick={() => aoEscolher(true)}
        >
          Sim
        </Botao>
        <Botao
          tamanho="pequeno"
          variante={valor === false ? 'primario' : 'neutro'}
          aria-pressed={valor === false}
          disabled={naoDesligado}
          onClick={() => aoEscolher(false)}
        >
          Não
        </Botao>
      </span>
    </fieldset>
  )
}

/** Pergunta "mesmo serviço e par?", os serviços e as opções (R12–R14). */
export function SecaoServicos() {
  const { estado, alterar, registrarCampo, naMudanca } = useFormularioOrcamento()
  const { orc } = estado
  const sim = orc.mesmoServicoEPar
  const atual = orc.itens[0] ? grupoDoServico(orc.itens[0].servico) : null

  return (
    <section className="orc-servicos">
      <SimNao
        rotulo="Todos os arquivos terão o mesmo serviço e o mesmo par de idiomas?"
        valor={sim}
        aoEscolher={(s) => alterar((e) => responderMesmoServico(e, s))}
        // Na mudança, a resposta só vai para "Não" (serviço a mais); de "Não" não volta.
        simDesligado={naMudanca?.mesmoServicoEPar === false}
      />

      {sim !== null && (
        <fieldset className="orc-pergunta" {...registrarCampo({ nome: 'servicos' })}>
          <legend>{sim ? 'Serviço *' : 'Serviços *'}</legend>
          <span className="orc-botoes">
            {SERVICOS_DA_TELA.map((s) =>
              sim ? (
                <Botao
                  key={s}
                  tamanho="pequeno"
                  variante={atual === s ? 'primario' : 'neutro'}
                  aria-pressed={atual === s}
                  onClick={() => alterar((e, ctx) => marcarServico(e, s, true, ctx))}
                >
                  {ROTULO_DO_SERVICO_DA_TELA[s]}
                </Botao>
              ) : (
                <CaixaMarcar
                  key={s}
                  rotulo={ROTULO_DO_SERVICO_DA_TELA[s]}
                  checked={servicoMarcado(orc.itens, s)}
                  onChange={(ev) => {
                    const marcado = ev.target.checked
                    alterar((e, ctx) => marcarServico(e, s, marcado, ctx))
                  }}
                />
              ),
            )}
          </span>
        </fieldset>
      )}

      {/* Já marcada, a caixa continua à vista: sem ela não daria para desmarcar (T-196). */}
      {(((sim === false || orc.comOpcoes) && quantidadeDeBlocos(orc.itens) >= 2) ||
        opcoesAtivas(orc.comOpcoes, orc.itens, orc.opcoesPorServico)) && (
        <>
          <CaixaMarcar
            rotulo={<b>O cliente vai escolher um desses serviços</b>}
            checked={orc.comOpcoes}
            disabled={!!naMudanca}
            onChange={(ev) => {
              const ligado = ev.target.checked
              alterar((e) => ligarOpcoes(e, ligado))
            }}
          />
          {orc.comOpcoes && (
            <SimNao
              rotulo="As opções têm os mesmos arquivos e o mesmo par de idiomas? (só muda o serviço)"
              valor={orc.opcoesMesmosArquivos}
              aoEscolher={(s) => alterar((e, ctx) => opcoesComMesmosArquivos(e, s, ctx))}
              simDesligado={!!naMudanca}
              naoDesligado={!!naMudanca}
            />
          )}
        </>
      )}
    </section>
  )
}
