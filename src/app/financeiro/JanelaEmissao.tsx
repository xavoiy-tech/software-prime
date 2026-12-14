import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useRef, useState } from 'react'
import { Campo } from '@/app/jobs/ResumoDoJob'
import { copiarTexto } from '@/app/orcamentos/formulario/useGravarOrcamento'
import { Botao, CampoAreaTexto, CampoData, CampoSelecao, CampoTexto, Janela, useAviso } from '@/app/ui'
import { type DataISO, hoje } from '@/domain/diasUteis'
import { formatarDecimalBR } from '@/domain/dinheiro'
import {
  conferirEmissaoDaJanela,
  dadosDaEmissao,
  descricaoSugeridaDaNota,
  documentoDaEmissao,
  modoInicialDaEmissao,
  OPCOES_DE_PENDENCIA,
  parcelaInicialDaEmissao,
  tipoDaNota,
  totaisDaNota,
} from '@/domain/emissaoDaNota'
import {
  chaveDoPdfDaNota,
  podeEmitir,
  podeRegistrarPendencia,
  podeRegistrarPendenciaNoJob,
  tituloDaEmissao,
  validarPdfDaNota,
} from '@/domain/faturamento'
import { type TipoPendencia, textoPendencia } from '@/domain/financeiro-nota'
import { formatarData, formatarDinheiro } from '@/domain/formato'
import type { ModoDeEmissao } from '@/domain/parcelas'
import type { PagamentoDaNota } from '@/domain/textoDaNota'
import { useAuth } from '@/lib/auth'
import { useClientes } from '@/lib/clientes'
import { useConfiguracaoEmpresa } from '@/lib/configuracao'
import {
  anexarPdfNaNota,
  CHAVE_PENDENCIAS,
  enviarPdfDaNota,
  type JobParaEmitir,
  registrarEmissao,
  registrarPendencia,
  resolverPendencia,
  useJobsParaEmitir,
} from '@/lib/faturamento'
import { useCalendario } from '@/lib/feriados'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import type { JobNaLista } from './useAFaturar'

interface Props {
  /** Os jobs da nota: um (nota por job) ou os do mês de um cliente (nota mensal). */
  jobs: JobNaLista[]
  aoFechar: () => void
}

/**
 * Janela "Emitir nota fiscal" / "Emitir invoice/fatura" (T-86 R3 a R6, R13', R15). Só mostra e chama: valores,
 * vencimento, descrição e conferências saem de `emissaoDaNota.ts` e `faturamento.ts`; o banco confere tudo de novo.
 */
export function JanelaEmissao({ jobs, aoFechar }: Props) {
  const leitura = useJobsParaEmitir(
    jobs.map((j) => j.id),
    true,
  )
  const clientes = useClientes()
  const configuracao = useConfiguracaoEmpresa()
  const idiomas = useCatalogoDeIdiomas()
  const feriados = useCalendario()

  const documento = documentoDaEmissao(jobs)
  const falhou = [leitura, clientes, configuracao, idiomas].some((c) => c.isError) || !!feriados.erro
  const calendario = feriados.calendario

  return (
    <Janela aberta aoFechar={aoFechar} titulo={tituloDaEmissao(documento)}>
      {leitura.data && clientes.data && configuracao.data && idiomas.data && calendario ? (
        <Formulario
          jobs={jobs}
          leitura={leitura.data}
          cliente={clientes.data.find((c) => c.id === jobs[0].clienteId) ?? null}
          impostoPadrao={configuracao.data.impostoPct}
          pagamento={{
            banco: configuracao.data.banco,
            agencia: configuracao.data.agencia,
            conta: configuracao.data.conta,
            chave: configuracao.data.chavePix,
            tipo: configuracao.data.tipoChavePix,
            titular: configuracao.data.titularPix,
          }}
          catalogo={idiomas.data}
          calendario={calendario}
          aoFechar={aoFechar}
        />
      ) : falhou ? (
        <p className="erro" role="alert">
          Não foi possível carregar os dados da nota.
        </p>
      ) : (
        <p className="nota">Carregando…</p>
      )}
    </Janela>
  )
}

type Cliente = NonNullable<ReturnType<typeof useClientes>['data']>[number]

interface FormularioProps {
  jobs: JobNaLista[]
  leitura: Map<string, JobParaEmitir>
  cliente: Cliente | null
  /** Imposto padrão de Configurações (escala 2): o de toda nota, salvo invoice (T-168). */
  impostoPadrao: number
  /** Banco e chave Pix da empresa (Configurações); nunca de pessoa da equipe. */
  pagamento: PagamentoDaNota
  catalogo: NonNullable<ReturnType<typeof useCatalogoDeIdiomas>['data']>
  calendario: NonNullable<ReturnType<typeof useCalendario>['calendario']>
  aoFechar: () => void
}

function Formulario({
  jobs,
  leitura,
  cliente,
  impostoPadrao,
  pagamento,
  catalogo,
  calendario,
  aoFechar,
}: FormularioProps) {
  const { pessoa } = useAuth()
  const perfil = pessoa?.perfil ?? null
  const { avisar } = useAviso()
  const qc = useQueryClient()
  const diaDeHoje = hoje()
  const documento = documentoDaEmissao(jobs)
  const so = jobs.length === 1 ? jobs[0] : null
  const modos: ModoDeEmissao[] = so?.modos ?? ['unica']

  const [modo, setModo] = useState<ModoDeEmissao>(modoInicialDaEmissao(modos))
  const [parcelaNumero, setParcelaNumero] = useState<number | null>(so ? parcelaInicialDaEmissao(so) : null)
  const [numero, setNumero] = useState('')
  const [emissao, setEmissao] = useState<string>(diaDeHoje)
  const [vencimentoDigitado, setVencimentoDigitado] = useState<string | null>(null)
  const [descricaoDigitada, setDescricaoDigitada] = useState<string | null>(null)
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [erroDoArquivo, setErroDoArquivo] = useState<string | null>(null)
  const [erros, setErros] = useState<string[]>([])
  const [gravando, setGravando] = useState(false)
  const ocupado = useRef(false)
  const campoArquivo = useRef<HTMLInputElement>(null)
  /** O PDF da nota já registrada que ainda falta anexar; `enviado` = já está no bucket (só falta ligar à nota). */
  const pdf = useRef<{ notaId: string; arquivo: File; chave: string; enviado: boolean } | null>(null)
  /** Nota registrada cujo PDF não foi anexado: a janela só oferece tentar de novo. */
  const [semPdf, setSemPdf] = useState<string | null>(null)
  const [erroDoPdf, setErroDoPdf] = useState<string | null>(null)

  const emissaoValida = /^\d{4}-\d{2}-\d{2}$/.test(emissao) ? (emissao as DataISO) : null

  const dados = useMemo(
    () => dadosDaEmissao({ jobs, modo, parcelaNumero, emissao: emissaoValida, cal: calendario }),
    [jobs, modo, parcelaNumero, emissaoValida, calendario],
  )
  const vencimento = vencimentoDigitado ?? dados.vencimentoSugerido ?? ''
  /** O vencimento no texto é o da janela (digitado ou sugerido). */
  const vencimentoNaJanela = /^\d{4}-\d{2}-\d{2}$/.test(vencimento) ? (vencimento as DataISO) : null

  // T-168: o imposto padrão sobre o total da nota, uma vez; invoice sem imposto. A tela e o texto mostram os mesmos.
  const valores = useMemo(
    () =>
      totaisDaNota({
        valores: dados.valores.map((v) => v.valor),
        padraoPct: impostoPadrao,
        documentoFiscal: jobs[0].documentoFiscal,
      }),
    [dados.valores, impostoPadrao, jobs],
  )

  const sugerida = useMemo(
    () =>
      descricaoSugeridaDaNota({
        itens: jobs.flatMap((j) => leitura.get(j.id)?.itens ?? []),
        catalogo,
        jobs: jobs.map((j) => ({ rotulo: j.rotulo, pedidoCompra: j.pedidoCompra })),
        orcamentos: jobs.map((j) => {
          const l = leitura.get(j.id)
          const cadastrado = cliente?.solicitantes.find((s) => s.id === l?.solicitanteId)?.nome
          return { numero: l?.orcamentoNumero ?? '', solicitante: l?.solicitanteNome ?? cadastrado ?? null }
        }),
        vencimento: {
          vencimento: vencimentoNaJanela,
          parcelas: dados.parcelasDaNotaUnica
            ? {
                parcelas: dados.parcelasDaNotaUnica.map((p) => p.parcela),
                vencimentos: dados.parcelasDaNotaUnica.map((p) => p.vencimento),
              }
            : null,
          parcelaVigente:
            so && dados.parcelaNumero !== null ? { numero: dados.parcelaNumero, de: so.parcelas.length } : null,
        },
        pagamento,
        totais: valores,
      }),
    [
      jobs,
      leitura,
      catalogo,
      dados.parcelasDaNotaUnica,
      dados.parcelaNumero,
      so,
      cliente,
      pagamento,
      vencimentoNaJanela,
      valores,
    ],
  )
  const descricao = descricaoDigitada ?? sugerida

  const comPendencia = jobs.filter((j) => j.pendencia !== null)
  const informacoes = jobs.flatMap((j) => {
    const texto = leitura.get(j.id)?.informacoesParaOFinanceiro?.trim()
    return texto ? [{ rotulo: j.rotulo, texto }] : []
  })
  const pedidosDeCompra = [...new Set(jobs.map((j) => j.pedidoCompra).filter((p): p is string => !!p))].join(', ')
  const podeCuidarDaPendencia = podeRegistrarPendencia(perfil) && jobs.every(podeRegistrarPendenciaNoJob)

  function aposGravar() {
    return Promise.all([
      qc.invalidateQueries({ queryKey: ['jobs'] }),
      qc.invalidateQueries({ queryKey: CHAVE_PENDENCIAS }),
      qc.invalidateQueries({ queryKey: ['avisos'] }),
    ])
  }

  function escolherArquivo(arq: File | null) {
    if (!arq) return
    const problema = validarPdfDaNota(arq)
    setErroDoArquivo(problema)
    setArquivo(problema ? null : arq)
    if (campoArquivo.current) campoArquivo.current.value = ''
  }

  async function copiarDescricao() {
    avisar((await copiarTexto(descricao)) ? 'Descrição copiada' : 'Não foi possível copiar.')
  }

  async function anexarPdf(): Promise<boolean> {
    const p = pdf.current
    if (!p) return true
    try {
      if (!p.enviado) {
        await enviarPdfDaNota(p.arquivo, p.chave)
        p.enviado = true
      }
      await anexarPdfNaNota(p.notaId, p.chave)
      pdf.current = null
      return true
    } catch (e) {
      setErroDoPdf(e instanceof Error ? e.message : 'Não foi possível anexar o PDF. Tente de novo.')
      return false
    }
  }

  async function tentarPdfDeNovo() {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErroDoPdf(null)
    try {
      if (await anexarPdf()) {
        avisar('PDF anexado')
        aoFechar()
      }
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  async function registrar() {
    if (ocupado.current) return
    const encontrados = conferirEmissaoDaJanela({
      numero,
      emissao: emissaoValida,
      hoje: diaDeHoje,
      vencimento: /^\d{4}-\d{2}-\d{2}$/.test(vencimento) ? (vencimento as DataISO) : null,
      modo,
      parcelaNumero,
      jobs: jobs.map((j) => ({ ...j, pendenciaAberta: j.pendencia !== null })),
    })
    setErros(encontrados)
    if (encontrados.length > 0 || emissaoValida === null) return
    ocupado.current = true
    setGravando(true)
    try {
      const notaId = await registrarEmissao({
        jobIds: jobs.map((j) => j.id),
        tipo: tipoDaNota(documento),
        numero,
        emissao: emissaoValida,
        vencimento: /^\d{4}-\d{2}-\d{2}$/.test(vencimento) ? (vencimento as DataISO) : null,
        descricao,
        parcelaNumero: dados.parcelaNumero,
      })
      const rotulo = `${documento === 'invoice' ? 'Invoice' : 'Nota'} ${numero.trim()}`
      await aposGravar()
      if (!arquivo) {
        avisar(`${rotulo} registrada`)
        aoFechar()
        return
      }
      // A nota já existe: o PDF vai depois, e se falhar a pessoa tenta de novo sem refazer a emissão.
      pdf.current = { notaId, arquivo, chave: chaveDoPdfDaNota(diaDeHoje, crypto.randomUUID()), enviado: false }
      if (await anexarPdf()) {
        avisar(`${rotulo} registrada`)
        aoFechar()
      } else setSemPdf(rotulo)
    } catch (e) {
      setErros([e instanceof Error ? e.message : 'Não foi possível registrar a emissão. Tente de novo.'])
      // A recusa quase sempre quer dizer que outra pessoa mexeu antes: a lista se atualiza.
      await aposGravar()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  async function mudarPendencia(passo: () => Promise<void>, aviso: string) {
    if (ocupado.current) return
    ocupado.current = true
    setGravando(true)
    setErros([])
    try {
      await passo()
      await aposGravar()
      avisar(aviso)
    } catch (e) {
      setErros([e instanceof Error ? e.message : 'Não foi possível salvar a pendência. Tente de novo.'])
      await aposGravar()
    } finally {
      ocupado.current = false
      setGravando(false)
    }
  }

  if (semPdf !== null) {
    return (
      <fieldset disabled={gravando} className="ficha-campos">
        <p className="erro" role="alert">
          {semPdf} registrada, mas o PDF não foi anexado.
        </p>
        {erroDoPdf && <p className="nota">{erroDoPdf}</p>}
        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao onClick={aoFechar}>Fechar</Botao>
          <Botao variante="primario" onClick={() => void tentarPdfDeNovo()}>
            Tentar de novo
          </Botao>
        </div>
      </fieldset>
    )
  }

  return (
    <fieldset disabled={gravando} className="ficha-campos">
      <p className="nota">{jobs.map((j) => j.rotulo).join(', ')}</p>

      {comPendencia.length > 0 && (
        <div className="orc-faixa">
          <span>
            Pendência:{' '}
            <b>
              {comPendencia
                .map((j) => {
                  const texto = textoPendencia(j.pendencia?.tipo ?? 'outro', j.pendencia?.texto)
                  return jobs.length > 1 ? `${j.rotulo}: ${texto}` : texto
                })
                .join(' · ')}
            </b>
          </span>
          {podeCuidarDaPendencia && (
            <>
              <span className="espaco" />
              <Botao
                tamanho="pequeno"
                onClick={() =>
                  void mudarPendencia(() => resolverPendencia(comPendencia.map((j) => j.id)), 'Pendência resolvida')
                }
              >
                Pendência resolvida
              </Botao>
            </>
          )}
        </div>
      )}

      <section className="ficha-campos">
        <h3>Cliente</h3>
        <div className="grade-form">
          <Campo rotulo="Nome">{cliente?.nome ?? jobs[0].clienteNome}</Campo>
          <Campo rotulo="CNPJ/CPF">{cliente?.documento || <span className="aviso-texto">não cadastrado</span>}</Campo>
          <div className="w2">
            <Campo rotulo="E-mail">{cliente?.email || <span className="aviso-texto">não cadastrado</span>}</Campo>
          </div>
          <Campo rotulo="Pedido de compra">{pedidosDeCompra || '—'}</Campo>
          <Campo rotulo="Condição de pagamento">{jobs[0].condicaoNome || '—'}</Campo>
        </div>
        {jobs[0].regrasDoCliente && <p className="aviso-texto">Financeiro: {jobs[0].regrasDoCliente}</p>}
        {informacoes.length > 0 && (
          <Campo rotulo="Informações para o financeiro">
            <span style={{ whiteSpace: 'pre-line' }}>
              {informacoes.map((i) => (jobs.length > 1 ? `${i.rotulo}: ${i.texto}` : i.texto)).join('\n')}
            </span>
          </Campo>
        )}
      </section>

      {so && modos.length > 1 && (
        <fieldset className="filtros-etiquetas">
          <legend className="campo-rotulo">Como emitir</legend>
          <Botao
            tamanho="pequeno"
            variante={modo === 'unica' ? 'primario' : 'neutro'}
            aria-pressed={modo === 'unica'}
            onClick={() => {
              setModo('unica')
              setVencimentoDigitado(null)
            }}
          >
            Uma nota com as {so.parcelas.length} parcelas
          </Botao>
          <Botao
            tamanho="pequeno"
            variante={modo === 'parcela' ? 'primario' : 'neutro'}
            aria-pressed={modo === 'parcela'}
            onClick={() => {
              setModo('parcela')
              setVencimentoDigitado(null)
            }}
          >
            Só uma parcela
          </Botao>
        </fieldset>
      )}

      {so && modo === 'parcela' && (
        <div className="grade-form">
          <CampoSelecao
            rotulo="Parcela"
            value={parcelaNumero === null ? '' : String(parcelaNumero)}
            onChange={(e) => {
              setParcelaNumero(e.target.value === '' ? null : Number(e.target.value))
              setVencimentoDigitado(null)
            }}
            opcoes={[...so.parcelasSemNota]
              .sort((a, b) => a.numero - b.numero)
              .map((p) => ({ valor: String(p.numero), rotulo: `${p.numero}ª · ${formatarDinheiro(p.valor, 'BRL')}` }))}
          />
        </div>
      )}

      {dados.parcelasDaNotaUnica && (
        <Campo rotulo="Parcelas">
          {dados.parcelasDaNotaUnica.map(({ parcela, vencimento: vence }) => (
            <span key={parcela.numero} className="linha-celula">
              {parcela.numero}ª · {formatarDinheiro(parcela.valor, 'BRL')} · vence {formatarData(vence)}
            </span>
          ))}
        </Campo>
      )}

      <section className="ficha-campos">
        <h3>Valores</h3>
        <div className="grade-form">
          <Campo rotulo="Valor bruto">{formatarDinheiro(valores.bruto.centavos, 'BRL')}</Campo>
          {valores.semImposto === 'invoice' ? (
            <Campo rotulo="Impostos">Não se aplica (invoice)</Campo>
          ) : (
            <Campo rotulo={`Impostos · ${formatarDecimalBR(valores.impostoPct, 2)}%`}>
              {formatarDinheiro(valores.imposto.centavos, 'BRL')}
            </Campo>
          )}
          <Campo rotulo="Líquido">{formatarDinheiro(valores.liquido.centavos, 'BRL')}</Campo>
        </div>
      </section>

      <section className="ficha-campos">
        <CampoAreaTexto
          rotulo="Descrição do serviço (sugestão)"
          rows={10}
          value={descricao}
          onChange={(e) => setDescricaoDigitada(e.target.value)}
        />
        {![pagamento.banco, pagamento.agencia, pagamento.conta].every((v) => v?.trim()) && (
          <p className="aviso-texto">Banco, agência ou conta não cadastrados em Configurações.</p>
        )}
        {!pagamento.chave?.trim() && <p className="aviso-texto">Chave Pix não cadastrada em Configurações.</p>}
        <div className="ficha-acoes">
          <Botao tamanho="pequeno" onClick={() => void copiarDescricao()}>
            Copiar
          </Botao>
        </div>
      </section>

      <section className="ficha-campos">
        <div className="grade-form">
          <CampoTexto rotulo="Nº da nota/fatura" value={numero} onChange={(e) => setNumero(e.target.value)} />
          <CampoData rotulo="Emissão" value={emissao} onChange={(e) => setEmissao(e.target.value)} />
          {dados.vencimentoDigitavel && (
            <CampoData
              rotulo={
                <>
                  Vencimento <span className="nota-celula">· {dados.baseDoVencimento}</span>
                </>
              }
              value={vencimento}
              onChange={(e) => setVencimentoDigitado(e.target.value)}
            />
          )}
        </div>
        <div className="ficha-acoes">
          <input
            ref={campoArquivo}
            type="file"
            accept="application/pdf"
            hidden
            onChange={(e) => escolherArquivo(e.target.files?.[0] ?? null)}
          />
          <span className="campo-rotulo">PDF da nota (opcional)</span>
          <Botao tamanho="pequeno" onClick={() => campoArquivo.current?.click()}>
            {arquivo ? 'Trocar PDF' : 'Anexar PDF'}
          </Botao>
          {arquivo && (
            <>
              <span className="nota-celula">{arquivo.name}</span>
              <Botao tamanho="pequeno" onClick={() => setArquivo(null)}>
                Remover
              </Botao>
            </>
          )}
        </div>
        {erroDoArquivo && (
          <p className="erro" role="alert">
            {erroDoArquivo}
          </p>
        )}
      </section>

      {podeCuidarDaPendencia && (
        <FormularioDaPendencia
          jobs={jobs}
          aoSalvar={(tipo, texto) =>
            mudarPendencia(
              () =>
                registrarPendencia(
                  jobs.map((j) => j.id),
                  tipo,
                  texto,
                ),
              'Pendência registrada',
            )
          }
        />
      )}

      {erros.length > 0 && (
        <div role="alert">
          {erros.map((e) => (
            <p key={e} className="erro">
              {e}
            </p>
          ))}
        </div>
      )}

      {podeEmitir(perfil) && (
        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao variante="primario" disabled={gravando} onClick={() => void registrar()}>
            Registrar emissão
          </Botao>
        </div>
      )}
    </fieldset>
  )
}

/** "Não dá para emitir agora? Registrar pendência": recolhido; o detalhe é opcional (R6). */
function FormularioDaPendencia({
  jobs,
  aoSalvar,
}: {
  jobs: JobNaLista[]
  aoSalvar: (tipo: TipoPendencia, texto: string) => Promise<void>
}) {
  const aberta = jobs.find((j) => j.pendencia)?.pendencia ?? null
  const [tipo, setTipo] = useState<TipoPendencia>(aberta?.tipo ?? 'pc')
  const [texto, setTexto] = useState(aberta?.texto ?? '')
  return (
    <details>
      <summary>Não dá para emitir agora? Registrar pendência</summary>
      <div className="grade-form">
        <CampoSelecao
          rotulo="Motivo"
          largura="dupla"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoPendencia)}
          opcoes={OPCOES_DE_PENDENCIA.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
        />
        <CampoTexto
          rotulo="Detalhe (opcional)"
          largura="dupla"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
      </div>
      <div className="ficha-acoes">
        <Botao tamanho="pequeno" onClick={() => void aoSalvar(tipo, texto)}>
          Salvar pendência
        </Botao>
      </div>
    </details>
  )
}
