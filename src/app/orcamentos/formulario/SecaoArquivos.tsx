import { useState } from 'react'
import { AreaDeSoltar, CaixaDeArquivos } from './CaixaDeArquivos'
import { ListaDeArquivos } from './ListaDeArquivos'
import { useFormularioOrcamento } from './ProvedorDoFormulario'
import { useLeituraDeArquivos } from './useLeituraDeArquivos'

/**
 * Arquivos do bloco (T-55, R1 a R21). Sem lista (ou em "Editar lista") mostra a caixa: selecionar arquivos ou pasta,
 * arrastar, colar os nomes. Com lista, a tabela com o que foi lido de cada arquivo. A leitura roda só no navegador.
 * Sempre pelo `useFormularioOrcamento()`.
 */
export function SecaoArquivos({ indice }: { indice: number }) {
  const { estado, somenteLeitura } = useFormularioOrcamento()
  const item = estado.orc.itens[indice]
  const [editando, setEditando] = useState(false)
  const { lendo, mensagens, ler } = useLeituraDeArquivos(item?.id ?? '', item?.servico === 'video')
  if (!item) return null
  if (somenteLeitura && !item.arquivos.length) return null

  const comLista = item.arquivos.length > 0
  const mostrarCaixa = !somenteLeitura && (!comLista || editando)

  async function escolher(arquivos: File[]) {
    if (await ler(arquivos)) setEditando(false)
  }

  return (
    <AreaDeSoltar aoSoltar={escolher} desabilitado={somenteLeitura || lendo > 0}>
      {mostrarCaixa ? (
        <CaixaDeArquivos
          key={editando ? 'editando' : 'novo'}
          indice={indice}
          video={item.servico === 'video'}
          editando={editando && comLista}
          lendo={lendo}
          mensagens={mensagens}
          aoEscolher={escolher}
          aoFechar={() => setEditando(false)}
        />
      ) : (
        <ListaDeArquivos indice={indice} lendo={lendo} mensagens={mensagens} aoEditar={() => setEditando(true)} />
      )}
    </AreaDeSoltar>
  )
}
