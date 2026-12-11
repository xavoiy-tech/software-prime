import { type FormEvent, useState } from 'react'
import {
  Botao,
  CaixaMarcar,
  CampoAreaTexto,
  CampoSelecao,
  CampoTexto,
  EtiquetaEtapa,
  GradeFormulario,
  Janela,
  useAviso,
} from '@/app/ui'
import {
  type Capacidade,
  type CapacidadeSelecionada,
  checarCoordenacao,
  ETAPA_PAR_RARO,
  etapasPorCapacidade,
  type Funcao,
  normalizarCapacidades,
  type Perfil,
  type TipoEtapa,
  validarPessoaInterna,
} from '@/domain/equipe'
import {
  mensagemDeErro,
  type PessoaCadastro,
  useDefinirAtivo,
  useDefinirAusencia,
  useSalvarPessoaInterna,
} from '@/lib/equipe'
import { OPCOES_ACESSO } from './rotulos'

const FUNCAO_PADRAO = 'Tradutor/Revisor'

interface Props {
  /** null = nova pessoa. */
  pessoa: PessoaCadastro | null
  pessoas: PessoaCadastro[]
  funcoes: Funcao[]
  tiposEtapa: TipoEtapa[]
  capacidades: Capacidade[]
  /** id da pessoa logada. */
  eu: string
  aoFechar: () => void
}

type Marcadas = Record<string, { prioridade: number; parRaro: boolean }>

function marcadasDe(pessoa: PessoaCadastro | null, capacidades: Capacidade[]): Marcadas {
  const m: Marcadas = {}
  if (!pessoa) return m
  for (const c of capacidades)
    if (c.ativo && c.pessoaId === pessoa.id) m[c.etapaCod] = { prioridade: c.prioridade, parRaro: c.parRaro }
  return m
}

/** Ficha do executor interno: dados, nível de acesso e etapas que faz. */
export function PessoaInternaForm({ pessoa, pessoas, funcoes, tiposEtapa, capacidades, eu, aoFechar }: Props) {
  const { avisar } = useAviso()
  const salvar = useSalvarPessoaInterna()
  const definirAtivo = useDefinirAtivo()
  const definirAusencia = useDefinirAusencia()

  const funcaoInicial = pessoa ? pessoa.funcao : funcoes.some((f) => f.nome === FUNCAO_PADRAO) ? FUNCAO_PADRAO : null
  const [num, setNum] = useState(pessoa?.num ?? '')
  const [nome, setNome] = useState(pessoa?.nome ?? '')
  const [funcao, setFuncao] = useState<string | null>(funcaoInicial)
  const [assinatura, setAssinatura] = useState(pessoa?.nomeAssinatura ?? '')
  const [perfil, setPerfil] = useState<Perfil | null>(pessoa?.perfil ?? null)
  const [obs, setObs] = useState(pessoa?.obs ?? '')
  const [marcadas, setMarcadas] = useState<Marcadas>(() => marcadasDe(pessoa, capacidades))
  const [erros, setErros] = useState<string[]>([])
  const [confirmando, setConfirmando] = useState(false)
  const [ausente, setAusente] = useState(pessoa?.ausente ?? false)

  const funcaoAtual = funcoes.find((f) => f.nome === funcao) ?? null
  const administrativa = !!funcaoAtual?.administrativa
  const etapas = etapasPorCapacidade(tiposEtapa)
  const todas = etapas.length > 0 && etapas.every((e) => marcadas[e.codigo])
  const ocupado = salvar.isPending || definirAtivo.isPending || definirAusencia.isPending

  // Funções ativas, mais a atual da pessoa se tiver sido desativada depois.
  const opcoesFuncao = [
    ...(funcao ? [] : [{ valor: '', rotulo: '—' }]),
    ...funcoes.filter((f) => f.ativo || f.nome === pessoa?.funcao).map((f) => ({ valor: f.nome, rotulo: f.nome })),
  ]

  function trocarFuncao(valor: string) {
    const nova = valor || null
    setFuncao(nova)
    if (funcoes.find((f) => f.nome === nova)?.administrativa) setMarcadas({})
  }

  function marcar(cod: string, sim: boolean) {
    setMarcadas((m) => {
      const n = { ...m }
      if (sim) n[cod] = m[cod] ?? { prioridade: 0, parRaro: false }
      else delete n[cod]
      return n
    })
  }

  function marcarTodas(sim: boolean) {
    setMarcadas((m) => {
      if (!sim) return {}
      const n: Marcadas = {}
      for (const e of etapas) n[e.codigo] = m[e.codigo] ?? { prioridade: 0, parRaro: false }
      return n
    })
  }

  function ajustar(cod: string, mudanca: Partial<Marcadas[string]>) {
    setMarcadas((m) => (m[cod] ? { ...m, [cod]: { ...m[cod], ...mudanca } } : m))
  }

  async function aoSalvar(e: FormEvent) {
    e.preventDefault()
    const lista = validarPessoaInterna(
      { id: pessoa?.id, num, nome, funcao, funcaoAnterior: pessoa?.funcao ?? null },
      pessoas,
      funcoes,
    )
    const coord = checarCoordenacao(eu, pessoa, { perfil, ativo: pessoa?.ativo ?? true }, pessoas)
    if (coord) lista.push(coord)
    setErros(lista)
    if (lista.length) return

    const selecionadas: CapacidadeSelecionada[] = Object.entries(marcadas).map(([etapaCod, v]) => ({ etapaCod, ...v }))
    try {
      await salvar.mutateAsync({
        pessoa: {
          id: pessoa?.id,
          num: num.trim(),
          nome: nome.trim(),
          funcao,
          perfil,
          nomeAssinatura: assinatura,
          obs,
        },
        capacidades: normalizarCapacidades(selecionadas, tiposEtapa, funcaoAtual),
      })
      avisar('Equipe atualizada')
      aoFechar()
    } catch (erro) {
      setErros([mensagemDeErro(erro)])
    }
  }

  /** Liga e desliga na hora (como Desativar), sem esperar o Salvar. Só do comercial ativo (o banco confere). */
  async function aoMarcarAusente(valor: boolean) {
    if (!pessoa) return
    setErros([])
    try {
      await definirAusencia.mutateAsync({ id: pessoa.id, ausente: valor })
      setAusente(valor)
      avisar(valor ? 'Marcado como ausente' : 'Ausência retirada')
    } catch (erro) {
      setErros([mensagemDeErro(erro)])
    }
  }

  async function aoDesativar() {
    if (!pessoa) return
    if (!confirmando) {
      setConfirmando(true)
      return
    }
    const coord = checarCoordenacao(eu, pessoa, { perfil: pessoa.perfil, ativo: false }, pessoas)
    if (coord) {
      setErros([coord])
      setConfirmando(false)
      return
    }
    try {
      await definirAtivo.mutateAsync({ id: pessoa.id, ativo: false })
      avisar('Pessoa desativada')
      aoFechar()
    } catch (erro) {
      setErros([mensagemDeErro(erro)])
      setConfirmando(false)
    }
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo={pessoa ? pessoa.nome : 'Novo executor interno'}>
      <form className="ficha" onSubmit={aoSalvar} noValidate>
        <GradeFormulario>
          <CampoTexto rotulo="Nº" inputMode="numeric" value={num} onChange={(e) => setNum(e.target.value)} />
          <CampoTexto rotulo="Nome" largura="dupla" value={nome} onChange={(e) => setNome(e.target.value)} required />
          <CampoSelecao
            rotulo="Função"
            opcoes={opcoesFuncao}
            value={funcao ?? ''}
            onChange={(e) => trocarFuncao(e.target.value)}
          />
          <CampoTexto
            rotulo="Nome completo (assinatura)"
            largura="dupla"
            value={assinatura}
            onChange={(e) => setAssinatura(e.target.value)}
          />
          <CampoSelecao
            rotulo="Acesso"
            opcoes={OPCOES_ACESSO}
            value={perfil ?? ''}
            onChange={(e) => setPerfil((e.target.value || null) as Perfil | null)}
          />
        </GradeFormulario>

        {pessoa?.ativo && pessoa.perfil === 'comercial' && (
          <CaixaMarcar
            rotulo="Ausente"
            checked={ausente}
            disabled={ocupado}
            onChange={(e) => aoMarcarAusente(e.target.checked)}
          />
        )}

        {!administrativa && (
          <fieldset className="ficha-etapas">
            <legend>Etapas</legend>
            <CaixaMarcar rotulo="Todas" checked={todas} onChange={(e) => marcarTodas(e.target.checked)} />
            <ul>
              {etapas.map((et) => {
                const m = marcadas[et.codigo]
                return (
                  <li key={et.codigo}>
                    <CaixaMarcar
                      rotulo={
                        <>
                          <EtiquetaEtapa sigla={et.codigo} /> {et.nome}
                        </>
                      }
                      checked={!!m}
                      onChange={(e) => marcar(et.codigo, e.target.checked)}
                    />
                    {m && (
                      <span className="ficha-etapa-extras">
                        <CaixaMarcar
                          rotulo="prioridade"
                          checked={m.prioridade > 0}
                          onChange={(e) =>
                            ajustar(et.codigo, {
                              prioridade: e.target.checked
                                ? Math.max(1, marcadasDe(pessoa, capacidades)[et.codigo]?.prioridade ?? 1)
                                : 0,
                            })
                          }
                        />
                        {et.codigo === ETAPA_PAR_RARO && (
                          <CaixaMarcar
                            rotulo="também em par raro"
                            checked={m.parRaro}
                            onChange={(e) => ajustar(et.codigo, { parRaro: e.target.checked })}
                          />
                        )}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </fieldset>
        )}

        <CampoAreaTexto rotulo="Observações" rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />

        {erros.length > 0 && (
          <div role="alert">
            {erros.map((m) => (
              <p key={m} className="erro">
                {m}
              </p>
            ))}
          </div>
        )}

        <div className="ficha-acoes">
          {pessoa?.ativo && (
            <Botao variante="perigo" onClick={aoDesativar} disabled={ocupado}>
              {confirmando ? 'Confirmar desativação' : 'Desativar'}
            </Botao>
          )}
          <span className="espaco" />
          <Botao variante="primario" type="submit" disabled={ocupado}>
            Salvar
          </Botao>
        </div>
      </form>
    </Janela>
  )
}
