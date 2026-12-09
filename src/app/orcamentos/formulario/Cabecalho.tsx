import { useId, useMemo } from 'react'
import { Autocompletar, CampoSelecao } from '@/app/ui'
import { ROTULO_TIPO_CLIENTE, TIPOS_CLIENTE } from '@/domain/clientes'
import { formatarData } from '@/domain/formato'
import {
  clienteDoEstado,
  confirmarCliente,
  escolherCliente,
  escolherSolicitante,
  escolherTipoDoClienteNovo,
  tipoDoCliente,
} from '@/domain/orcamento/formularioCabecalho'
import type { TipoCliente } from '@/domain/orcamento/validacao'
import { CaixaDaPrevia } from './CaixaDaPrevia'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

const semAcao = <T,>(estado: T) => ({ estado, aviso: null })

/**
 * Cabeçalho (R4–R9): cliente, tipo, solicitante, consultor, "Criado em" e as particularidades do cliente; antes da
 * aprovação, a caixa "Orçamento prévio" (T-59).
 */
export function Cabecalho({ antesDaAprovacao }: { antesDaAprovacao: boolean }) {
  const { estado, alterar, cadastros, registrarCampo } = useFormularioOrcamento()
  const idCriadoEm = useId()
  const { clientes, consultores, pessoas, eu } = cadastros
  const cliente = clienteDoEstado(estado, clientes)
  const tipo = tipoDoCliente(estado, clientes)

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
            aoMudar={(valor, opcao) =>
              alterar((e) =>
                semAcao(
                  opcao
                    ? escolherCliente(e, opcao.rotulo, opcao.valor, clientes, consultores)
                    : escolherCliente(e, valor, null, clientes, consultores),
                ),
              )
            }
            aoSair={() => alterar((e) => semAcao(confirmarCliente(e, clientes, consultores)))}
          />
        </div>
        <CampoSelecao
          rotulo="Tipo de cliente *"
          opcoes={[
            { valor: '', rotulo: '' },
            ...TIPOS_CLIENTE.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_CLIENTE[t] })),
          ]}
          value={tipo ?? ''}
          disabled={!!estado.orc.clienteId}
          title={estado.orc.clienteId ? 'Vem do cadastro do cliente' : undefined}
          onChange={(e) =>
            alterar((x) =>
              semAcao(escolherTipoDoClienteNovo(x, (e.target.value || null) as TipoCliente | null, clientes)),
            )
          }
          {...registrarCampo({ nome: 'clienteTipo' })}
        />
        {tipo && tipo !== 'pf' && (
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
          <span className="campo-rotulo" id={idCriadoEm}>
            Criado em
          </span>
          <output className="orc-somente" aria-labelledby={idCriadoEm}>
            {formatarData(estado.orc.recebidoEm)}
          </output>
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
