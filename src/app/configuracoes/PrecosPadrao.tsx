import { type KeyboardEvent, useMemo, useState } from 'react'
import { Botao, CampoSelecao, CampoValor, type Coluna, GradeFormulario, Tabela, useAviso } from '@/app/ui'
import { centavosParaEscala4, formatarDecimalBR } from '@/domain/dinheiro'
import { formatarDinheiro } from '@/domain/formato'
import {
  agruparPares,
  alteracoesDosPrecos,
  direcaoDoPar,
  type NovoPar,
  type ParDoPadrao,
  validarNovoPar,
} from '@/domain/orcamento/precoPadrao'
import type { IdiomaDaLista } from '@/lib/orcamentos'
import { mensagemDeErroPrecosPadrao, type PrecoPadraoCadastro, useGravarPrecosPadrao } from '@/lib/precosPadrao'

// Tabela padrão de preços por lauda (T-123): a coordenação altera os valores, desativa e reativa pares e acrescenta
// um par novo. Vale para o cliente que não tem preço próprio do serviço. Sem moeda estrangeira: tudo em reais.

const OPCOES_SERVICO = [
  { valor: 'simples', rotulo: 'Simples' },
  { valor: 'juramentada', rotulo: 'Juramentada' },
  { valor: 'revisao', rotulo: 'Revisão' },
]

type Par = ParDoPadrao<PrecoPadraoCadastro>

/** "Tradução simples", "Versão juramentada", "Revisão". */
function rotuloDoServico(p: Par): string {
  if (p.servico === 'revisao') return 'Revisão'
  return `${p.direcao === 'versao' ? 'Versão' : 'Tradução'} ${p.servico === 'juramentada' ? 'juramentada' : 'simples'}`
}

const textoDoValor = (l: PrecoPadraoCadastro | null) =>
  l?.valor === null || l === null ? '' : formatarDecimalBR(l.valor, 4, { minimoCasas: 2 })

/** Enter num campo da tabela não deve enviar o formulário das configurações (que tem o seu Salvar). */
const barrarEnter = (e: KeyboardEvent) => {
  if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault()
}

/** O que a pessoa mexeu na tabela de preços e ainda não foi gravado. Quem grava é o "Salvar" do topo das Configurações. */
export function useEdicaoPrecosPadrao(linhas: PrecoPadraoCadastro[]) {
  // Só o que a pessoa mexeu fica aqui; o resto vem do banco.
  const [digitado, setDigitado] = useState<Record<string, string>>({})
  const [ativos, setAtivos] = useState<Record<string, boolean>>({})
  const [erros, setErros] = useState<Record<string, string>>({})
  const pares = useMemo(() => agruparPares(linhas), [linhas])

  const ativoDoPar = (p: Par) => ativos[p.chave] ?? (p.pj ?? p.pf)?.ativo !== false
  const textoDe = (l: PrecoPadraoCadastro | null) => (l ? (digitado[l.id] ?? textoDoValor(l)) : '')
  const calculo = alteracoesDosPrecos(pares, (l) => textoDe(l), ativoDoPar)
  const pendentes = new Set(calculo.alteradas.map((l) => l.id))

  /** Confere os valores: mostra os erros e devolve as linhas a gravar, ou `null` se algum valor está errado. */
  function conferir(): PrecoPadraoCadastro[] | null {
    setErros(calculo.erros)
    return Object.keys(calculo.erros).length > 0 ? null : calculo.alteradas
  }
  function limpar() {
    setDigitado({})
    setAtivos({})
  }
  return {
    pares,
    ativoDoPar,
    textoDe,
    erros,
    setErros,
    setDigitado,
    setAtivos,
    conferir,
    limpar,
    pendentes,
    quantidadePendente: pendentes.size,
  }
}

export type EdicaoPrecosPadrao = ReturnType<typeof useEdicaoPrecosPadrao>

export function BlocoPrecosPadrao({
  linhas,
  idiomas,
  edicao,
}: {
  linhas: PrecoPadraoCadastro[]
  idiomas: IdiomaDaLista[]
  edicao: EdicaoPrecosPadrao
}) {
  const { avisar } = useAviso()
  const gravar = useGravarPrecosPadrao()
  const { pares, ativoDoPar, textoDe, erros, setErros, setDigitado, setAtivos, pendentes } = edicao
  const [novo, setNovo] = useState<NovoPar>({ servico: 'simples', idiomaOrigem: '', idiomaDestino: '' })
  const [novoPj, setNovoPj] = useState<number | null>(null)
  const [novoPf, setNovoPf] = useState<number | null>(null)
  const [erroNovo, setErroNovo] = useState<string | null>(null)
  const [erroAoAcrescentar, setErroAoAcrescentar] = useState<string | null>(null)

  const nomes = useMemo(() => new Map(idiomas.map((i) => [i.codigo, i.nome])), [idiomas])
  const nomeDe = (codigo: string | null) => (codigo ? (nomes.get(codigo) ?? codigo) : '')
  const opcoesIdioma = useMemo(
    () => [
      { valor: '', rotulo: '—' },
      ...idiomas.filter((i) => i.ativo).map((i) => ({ valor: i.codigo, rotulo: i.nome })),
    ],
    [idiomas],
  )
  const errosDaTabela = [...new Set(Object.values(erros).filter(Boolean))]

  async function acrescentar() {
    setErroAoAcrescentar(null)
    const falta = validarNovoPar(novo, linhas)
    const semValor = novoPj === null || novoPf === null
    setErroNovo(falta ?? (semValor ? 'Informe os dois valores.' : null))
    if (falta || novoPj === null || novoPf === null) return
    const destino = novo.servico === 'revisao' ? null : novo.idiomaDestino
    const direcao = destino ? direcaoDoPar(novo.idiomaOrigem, destino) : null
    // Par desativado que volta: reaproveita as linhas que já existem (a chave do banco não se repete).
    const mesmoPar = (l: PrecoPadraoCadastro, tipo: 'pj' | 'pf') =>
      l.servico === novo.servico &&
      l.idiomaOrigem === novo.idiomaOrigem &&
      l.idiomaDestino === destino &&
      l.tipoCliente === tipo
    const linhaDe = (tipo: 'pj' | 'pf', centavos: number): PrecoPadraoCadastro => {
      const existente = linhas.find((l) => mesmoPar(l, tipo))
      return {
        id: existente?.id ?? crypto.randomUUID(),
        servico: novo.servico,
        direcao,
        idiomaOrigem: novo.idiomaOrigem,
        idiomaDestino: destino,
        tipoCliente: tipo,
        unidade: 'lauda',
        valor: centavosParaEscala4(centavos),
        moeda: 'BRL',
        ativo: true,
        valorMinimo: existente?.valorMinimo ?? null,
      }
    }
    try {
      await gravar.mutateAsync([linhaDe('pj', novoPj), linhaDe('pf', novoPf)])
      setNovo({ servico: novo.servico, idiomaOrigem: '', idiomaDestino: '' })
      setNovoPj(null)
      setNovoPf(null)
      setErroNovo(null)
      setErroAoAcrescentar(null)
      avisar('Par acrescentado')
    } catch (erro) {
      setErroAoAcrescentar(mensagemDeErroPrecosPadrao(erro))
    }
  }

  const campo = (l: PrecoPadraoCadastro | null, rotulo: string, ativo: boolean) =>
    l ? (
      <input
        type="text"
        inputMode="decimal"
        className="num"
        aria-label={rotulo}
        aria-invalid={erros[l.id] ? true : undefined}
        disabled={!ativo}
        onKeyDown={barrarEnter}
        value={textoDe(l)}
        onChange={(e) => {
          setDigitado((d) => ({ ...d, [l.id]: e.target.value }))
          setErros((x) => ({ ...x, [l.id]: '' }))
        }}
      />
    ) : null

  const colunas: Coluna<Par>[] = [
    {
      id: 'servico',
      titulo: 'Serviço',
      celula: (p) => <b>{rotuloDoServico(p)}</b>,
    },
    {
      id: 'idiomas',
      titulo: 'Idiomas',
      celula: (p) => {
        const idiomasDoPar = p.idiomaDestino
          ? `${nomeDe(p.idiomaOrigem)} para ${nomeDe(p.idiomaDestino)}`
          : nomeDe(p.idiomaOrigem)
        const minimo = p.pj?.valorMinimo ?? p.pf?.valorMinimo ?? null
        return minimo === null ? (
          idiomasDoPar
        ) : (
          <>
            {idiomasDoPar} <span className="nota">· mínimo de {formatarDinheiro(minimo, 'BRL')} por orçamento</span>
          </>
        )
      },
    },
    {
      id: 'pj',
      titulo: 'Pessoa jurídica (R$)',
      numerica: true,
      celula: (p) => campo(p.pj, `Pessoa jurídica, ${rotuloDoPar(p)}`, ativoDoPar(p)),
    },
    {
      id: 'pf',
      titulo: 'Pessoa física (R$)',
      numerica: true,
      celula: (p) => campo(p.pf, `Pessoa física, ${rotuloDoPar(p)}`, ativoDoPar(p)),
    },
    {
      id: 'acao',
      titulo: '',
      largura: '1%',
      celula: (p) => (
        <>
          <Botao tamanho="linha" onClick={() => setAtivos((a) => ({ ...a, [p.chave]: !ativoDoPar(p) }))}>
            {ativoDoPar(p) ? 'Desativar' : 'Reativar'}
          </Botao>
          {[p.pj, p.pf].some((l) => l && pendentes.has(l.id)) && <span className="nota"> Não salvo</span>}
        </>
      ),
    },
  ]

  function rotuloDoPar(p: Par) {
    const idiomasDoPar = p.idiomaDestino
      ? `${nomeDe(p.idiomaOrigem)} para ${nomeDe(p.idiomaDestino)}`
      : nomeDe(p.idiomaOrigem)
    return `${rotuloDoServico(p)}, ${idiomasDoPar}`
  }

  const revisao = novo.servico === 'revisao'

  return (
    <>
      <section className="card bloco">
        <h3>Preços por lauda (tabela padrão)</h3>
        <Tabela colunas={colunas} linhas={pares} chave={(p) => p.chave} vazio="Nenhum preço padrão cadastrado." />
        {errosDaTabela.map((mensagem) => (
          <p key={mensagem} className="erro" role="alert">
            {mensagem}
          </p>
        ))}
        <p className="nota">
          {edicao.quantidadePendente > 0
            ? 'Alterações nos preços ainda não salvas: use o botão Salvar no topo da tela.'
            : 'Alterações nos preços (valores, Desativar e Reativar) são gravadas pelo botão Salvar no topo da tela.'}
        </p>
      </section>
      <section className="card bloco">
        <h3>Acrescentar par</h3>
        <GradeFormulario>
          <CampoSelecao
            rotulo="Serviço"
            value={novo.servico}
            opcoes={OPCOES_SERVICO}
            onChange={(e) => setNovo({ ...novo, servico: e.target.value as NovoPar['servico'] })}
          />
          <CampoSelecao
            rotulo={revisao ? 'Idioma' : 'De'}
            value={novo.idiomaOrigem}
            opcoes={opcoesIdioma}
            onChange={(e) => setNovo({ ...novo, idiomaOrigem: e.target.value })}
          />
          {!revisao && (
            <CampoSelecao
              rotulo="Para"
              value={novo.idiomaDestino}
              opcoes={opcoesIdioma}
              onChange={(e) => setNovo({ ...novo, idiomaDestino: e.target.value })}
            />
          )}
          <CampoValor
            rotulo="Pessoa jurídica (R$)"
            centavos={novoPj}
            aoMudar={(c) => setNovoPj(c)}
            onKeyDown={barrarEnter}
          />
          <CampoValor
            rotulo="Pessoa física (R$)"
            centavos={novoPf}
            aoMudar={(c) => setNovoPf(c)}
            onKeyDown={barrarEnter}
          />
        </GradeFormulario>
        {erroNovo && (
          <p className="erro" role="alert">
            {erroNovo}
          </p>
        )}
        {erroAoAcrescentar && (
          <p className="erro" role="alert">
            {erroAoAcrescentar}
          </p>
        )}
        <p className="nota">Acrescentar par grava na hora, sem esperar o Salvar do topo.</p>
        <div className="acoes">
          <Botao disabled={gravar.isPending} onClick={acrescentar}>
            Acrescentar
          </Botao>
        </div>
      </section>
    </>
  )
}
