import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Botao, useAviso } from '@/app/ui'
import { type ClienteCadastro, ROTULO_TIPO_CLIENTE, TIPOS_CLIENTE_OFERECIDOS } from '@/domain/clientes'
import { informarTipoDoCliente, oQueSaiSeForPessoaFisica, textoDoQueSai } from '@/domain/orcamento/formularioCabecalho'
import type { TipoCliente } from '@/domain/orcamento/validacao'
import { CHAVE_CLIENTES, mensagemDeErroCliente, useInformarTipoDoCliente } from '@/lib/clientes'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

/**
 * T-190: "Tipo de cliente" do cliente cadastrado sem tipo. Grava no cadastro, e só depois de confirmar: são botões (e
 * não uma lista, que troca de valor com uma tecla) e a confirmação diz o que sai do orçamento aberto.
 */
export function TipoDoClienteSemTipo({ cliente }: { cliente: ClienteCadastro }) {
  const { estado, alterar, cadastros, registrarCampo } = useFormularioOrcamento()
  const { avisar, avisarErro } = useAviso()
  const qc = useQueryClient()
  const informarTipo = useInformarTipoDoCliente()
  const [escolha, setEscolha] = useState<TipoCliente | null>(null)
  const sai = escolha === 'pf' ? oQueSaiSeForPessoaFisica(estado) : null

  async function gravar(tipo: TipoCliente) {
    try {
      const gravou = await informarTipo.mutateAsync({ id: cliente.id, tipo })
      // Com o cadastro já relido.
      const lista = qc.getQueryData<ClienteCadastro[]>(CHAVE_CLIENTES) ?? cadastros.clientes
      const noCadastro = lista.find((c) => c.id === cliente.id)?.tipo ?? null
      if (gravou) {
        alterar((e) => ({ estado: informarTipoDoCliente(e, tipo, lista), aviso: null }))
        avisar('Tipo gravado no cadastro do cliente.')
      } else if (noCadastro) {
        // Outra pessoa escolheu: nada sai do orçamento sem confirmação (o "Salvar" avisa).
        avisarErro(`Outra pessoa já informou o tipo deste cliente: ${ROTULO_TIPO_CLIENTE[noCadastro].toLowerCase()}.`)
      } else avisarErro('Não foi possível salvar. Tente de novo.')
    } catch (erro) {
      avisarErro(mensagemDeErroCliente(erro))
    }
  }

  return (
    <>
      <div className="campo" {...registrarCampo({ nome: 'clienteTipo' })}>
        <span className="campo-rotulo">Tipo de cliente</span>
        <span className="orc-botoes">
          {TIPOS_CLIENTE_OFERECIDOS.map((t) => (
            <Botao
              key={t}
              tamanho="pequeno"
              variante={escolha === t ? 'primario' : 'neutro'}
              aria-pressed={escolha === t}
              title="Fica gravado no cadastro do cliente"
              disabled={informarTipo.isPending}
              onClick={() => setEscolha(t)}
            >
              {ROTULO_TIPO_CLIENTE[t]}
            </Botao>
          ))}
        </span>
      </div>
      {escolha && (
        <fieldset className="orc-faixa" disabled={informarTipo.isPending} style={{ gridColumn: '1 / -1' }}>
          <legend className="so-leitor">Confirmar o tipo do cliente</legend>
          <p style={{ margin: 0 }}>
            Gravar <b>{ROTULO_TIPO_CLIENTE[escolha].toLowerCase()}</b> no cadastro de {cliente.nome}?
            {sai && ` O que sai deste orçamento: ${textoDoQueSai(sai)}.`}
            {escolha === 'pf' && ' Os preços sugeridos passam aos de pessoa física.'}
          </p>
          <span className="espaco" />
          <Botao tamanho="pequeno" onClick={() => setEscolha(null)}>
            Cancelar
          </Botao>
          <Botao tamanho="pequeno" variante="primario" onClick={() => void gravar(escolha)}>
            Gravar no cadastro
          </Botao>
        </fieldset>
      )}
    </>
  )
}
