import { useEffect, useMemo, useRef, useState } from 'react'
import { Autocompletar, Botao, CampoSelecao } from '@/app/ui'
import { ROTULO_TIPO_CLIENTE, TIPOS_CLIENTE_OFERECIDOS, tiposParaEscolha } from '@/domain/clientes'
import { formatarData } from '@/domain/formato'
import { situacaoDoClienteDigitado } from '@/domain/orcamento/clienteDigitado'
import {
  clienteCadastradoSemTipo,
  clienteDoEstado,
  confirmarCliente,
  escolherCliente,
  escolherSolicitante,
  escolherTipoDoClienteNovo,
  pedeSolicitante,
  tipoDoCliente,
} from '@/domain/orcamento/formularioCabecalho'
import type { TipoCliente } from '@/domain/orcamento/validacao'
import { CaixaDaPrevia } from './CaixaDaPrevia'
import { useFormularioOrcamento } from './ProvedorDoFormulario'
import { TipoDoClienteSemTipo } from './TipoDoClienteSemTipo'

/** Quanto tempo sem digitar até a faixa aparecer. */
const ATRASO_DA_FAIXA_MS = 600

const semAcao = <T,>(estado: T) => ({ estado, aviso: null })

/**
 * Cabeçalho (R4–R9): cliente, tipo, solicitante, consultor, "Criado em" e as particularidades do cliente; antes da
 * aprovação, a caixa "Orçamento prévio" (T-59).
 */
export function Cabecalho({ antesDaAprovacao }: { antesDaAprovacao: boolean }) {
  const { estado, alterar, cadastros, somenteLeitura, naMudanca, registrarCampo } = useFormularioOrcamento()
  const { clientes, consultores, pessoas, eu } = cadastros
  const cliente = clienteDoEstado(estado, clientes)
  const tipo = tipoDoCliente(estado, clientes)
  const semTipo = clienteCadastradoSemTipo(estado, clientes)
  const situacaoDoCliente = situacaoDoClienteDigitado(estado.clienteTexto, estado.orc.clienteId, tipo, clientes)

  // T-190: cliente cadastrado sem tipo pode ter o tipo informado aqui; em leitura e na mudança do pedido, não.
  const podeInformarTipo = semTipo && !somenteLeitura && !naMudanca

  // A faixa "não está no cadastro" só aparece depois de a pessoa parar de digitar ou sair do campo (docs/09: tela limpa).
  const [textoQuieto, setTextoQuieto] = useState(estado.clienteTexto)
  useEffect(() => {
    const t = setTimeout(() => setTextoQuieto(estado.clienteTexto), ATRASO_DA_FAIXA_MS)
    return () => clearTimeout(t)
  }, [estado.clienteTexto])
  const faixaDoNaoEncontrado = situacaoDoCliente.situacao === 'nao_encontrado' && textoQuieto === estado.clienteTexto
  // O tipo escolhido pelos botões da faixa vale só para aquele nome: mudar o nome pede a escolha de novo.
  const tipoPelosBotoes = useRef(false)

  const opcoesCliente = useMemo(
    () => clientes.filter((c) => c.ativo).map((c) => ({ valor: c.id, rotulo: c.nome })),
    [clientes],
  )
  const opcoesSolicitante = useMemo(
    () => (cliente?.solicitantes ?? []).map((s) => ({ valor: s.nome, rotulo: s.nome })),
    [cliente],
  )
  const opcoesConsultor = useMemo(() => {
    const lista = consultores.map((p) => ({ valor: p.id, rotulo: p.id === eu ? `${p.nome} (você)` : p.nome }))
    const atual = estado.orc.consultorId
    // Consultor já gravado e hoje desativado continua aparecendo como valor atual (T-52 detalhe 6).
    if (atual && !lista.some((o) => o.valor === atual)) {
      const p = pessoas.find((x) => x.id === atual)
      if (p) lista.push({ valor: p.id, rotulo: p.nome })
    }
    return [{ valor: '', rotulo: '' }, ...lista]
  }, [consultores, pessoas, eu, estado.orc.consultorId])

  return (
    <>
      <div className="orc-grade">
        <div className="orc-longo" {...registrarCampo({ nome: 'cliente' })}>
          <Autocompletar
            rotulo="Cliente *"
            opcoes={opcoesCliente}
            valor={estado.clienteTexto}
            permitirLivre
            aoMudar={(valor, opcao) => {
              const limparTipo = !opcao && tipoPelosBotoes.current
              if (opcao || limparTipo) tipoPelosBotoes.current = false
              alterar((e) => {
                if (opcao) return semAcao(escolherCliente(e, opcao.rotulo, opcao.valor, clientes, consultores))
                const novo = escolherCliente(e, valor, null, clientes, consultores)
                return semAcao(limparTipo ? escolherTipoDoClienteNovo(novo, null, clientes) : novo)
              })
            }}
            aoSair={() => {
              setTextoQuieto(estado.clienteTexto)
              alterar((e) => semAcao(confirmarCliente(e, clientes, consultores)))
            }}
          />
          {faixaDoNaoEncontrado && situacaoDoCliente.situacao === 'nao_encontrado' && (
            // Alvo do foco quando "Salvar" ou "Reservar número" recusam: o campo Tipo está travado nesta situação.
            <div className="orc-faixa" role="status" {...registrarCampo({ nome: 'clienteTipo' })}>
              <span>Este nome não está no cadastro de clientes.</span>
              {situacaoDoCliente.semelhantes.map((c) => (
                <Botao
                  key={c.id}
                  tamanho="pequeno"
                  onClick={() => alterar((e) => semAcao(escolherCliente(e, c.nome, c.id, clientes, consultores)))}
                >
                  Usar {c.nome}
                </Botao>
              ))}
              <span>Se é um cliente novo, cadastre como:</span>
              {TIPOS_CLIENTE_OFERECIDOS.map((t) => (
                <Botao
                  key={t}
                  tamanho="pequeno"
                  onClick={() => {
                    tipoPelosBotoes.current = true
                    alterar((e) => semAcao(escolherTipoDoClienteNovo(e, t, clientes)))
                  }}
                >
                  Cliente novo: {ROTULO_TIPO_CLIENTE[t].toLowerCase()}
                </Botao>
              ))}
            </div>
          )}
          {situacaoDoCliente.situacao === 'novo' && (
            <p className="nota-celula" role="status">
              Cliente novo: será cadastrado ao salvar.
              {situacaoDoCliente.semelhantes.length > 0 && (
                <>
                  {' '}
                  Quis dizer{' '}
                  {situacaoDoCliente.semelhantes.map((c, i) => (
                    <span key={c.id}>
                      {i > 0 && ' ou '}
                      <Botao
                        tamanho="linha"
                        onClick={() => alterar((e) => semAcao(escolherCliente(e, c.nome, c.id, clientes, consultores)))}
                      >
                        {c.nome}
                      </Botao>
                    </span>
                  ))}
                  ?
                </>
              )}
            </p>
          )}
        </div>
        {podeInformarTipo && cliente ? (
          <TipoDoClienteSemTipo key={cliente.id} cliente={cliente} />
        ) : (
          <CampoSelecao
            // Cliente cadastrado sem tipo (T-126): o campo não é obrigatório e fica em branco, travado.
            rotulo={semTipo ? 'Tipo de cliente' : 'Tipo de cliente *'}
            opcoes={[
              { valor: '', rotulo: '' },
              ...tiposParaEscolha(tipo).map((t) => ({ valor: t, rotulo: ROTULO_TIPO_CLIENTE[t] })),
            ]}
            value={tipo ?? ''}
            disabled={!!estado.orc.clienteId || faixaDoNaoEncontrado}
            title={
              semTipo
                ? 'Não informado no cadastro do cliente (vale como empresa)'
                : estado.orc.clienteId
                  ? 'Vem do cadastro do cliente'
                  : faixaDoNaoEncontrado
                    ? 'Escolha o cliente da lista ou cadastre como cliente novo'
                    : undefined
            }
            onChange={(e) => {
              tipoPelosBotoes.current = false
              alterar((x) =>
                semAcao(escolherTipoDoClienteNovo(x, (e.target.value || null) as TipoCliente | null, clientes)),
              )
            }}
            {...(faixaDoNaoEncontrado ? {} : registrarCampo({ nome: 'clienteTipo' }))}
          />
        )}
        {pedeSolicitante(estado, clientes) && (
          <div className="orc-longo" {...registrarCampo({ nome: 'solicitante' })}>
            <Autocompletar
              rotulo="Solicitante *"
              opcoes={opcoesSolicitante}
              valor={estado.solicitanteTexto}
              abrirAoClicar
              permitirLivre
              aoMudar={(valor) => alterar((e) => semAcao(escolherSolicitante(e, valor, clientes)))}
            />
          </div>
        )}
        <CampoSelecao
          rotulo="Consultor *"
          opcoes={opcoesConsultor}
          value={estado.orc.consultorId ?? ''}
          onChange={(e) => {
            const consultorId = e.target.value || null
            alterar((x) => semAcao({ ...x, orc: { ...x.orc, consultorId } }))
          }}
          {...registrarCampo({ nome: 'consultor' })}
        />
        {/* Campo fechado: não recebe foco nem edição (T-135). */}
        <div className="campo">
          <span className="campo-rotulo">Criado em</span>
          <span className="orc-somente">{formatarData(estado.orc.recebidoEm)}</span>
        </div>
      </div>

      {antesDaAprovacao && <CaixaDaPrevia />}

      {cliente?.particularidadesTrabalho?.trim() && (
        <p className="orc-destaque">
          <b>Particularidades do trabalho:</b> {cliente.particularidadesTrabalho}
        </p>
      )}
      {cliente?.particularidadesFinanceiro?.trim() && (
        <p className="orc-destaque">
          <b>Particularidades do financeiro:</b> {cliente.particularidadesFinanceiro}
        </p>
      )}
    </>
  )
}
