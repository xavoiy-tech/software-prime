import { CaixaMarcar } from '@/app/ui'
import { riscoDeFormatacao } from '@/domain/arquivos'
import { textoDoAvisoDeFormatacao } from '@/domain/orcamento/arquivosDoItem'
import { NOME_DA_FORMATACAO, temFormatacao } from '@/domain/orcamento/item'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

/**
 * Aviso de formatação (T-55, R16): com a formatação "Não aplicável" (ou ainda sem escolha), arquivos que não são
 * editáveis (PDF, imagem) ou que têm imagens normalmente precisam de diagramação ou editoração. A caixa "Conferi"
 * desmarca a cada nova leitura; sem ela marcada, o Salvar recusa (`validacao.ts`).
 */
export function AvisoDeFormatacao({ n }: { n: number }) {
  const { estado, alterarItem, registrarCampo } = useFormularioOrcamento()
  const it = estado.orc.itens[n]
  if (!it) return null
  const risco = riscoDeFormatacao({
    servicoAceitaFormatacao: temFormatacao(it.servico),
    formatacao: it.formatacao ? NOME_DA_FORMATACAO[it.formatacao] : null,
    arquivos: it.arquivos,
  })
  if (!risco) return null
  return (
    <div className="w arq-aviso">
      {textoDoAvisoDeFormatacao(risco).map((linha) => (
        <p key={linha.destaque}>
          <b>{linha.destaque}</b>
          {linha.resto}
        </p>
      ))}
      <CaixaMarcar
        rotulo="Conferi: não há diagramação ou editoração a cobrar"
        checked={it.formatacaoConferida}
        onChange={(e) => alterarItem(n, { formatacaoConferida: e.target.checked })}
        {...registrarCampo({ nome: 'formatacaoConferida', item: n })}
      />
    </div>
  )
}
