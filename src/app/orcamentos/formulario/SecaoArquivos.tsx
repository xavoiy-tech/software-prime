import { useEffect, useState } from 'react'
import { CampoAreaTexto } from '@/app/ui'
import { nomesDeArquivos } from '@/domain/arquivos'
import { colarNomesDosArquivos } from '@/domain/orcamento/formulario'
import { useFormularioOrcamento } from './ProvedorDoFormulario'

const mesmaLista = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i])

/**
 * Arquivos do bloco (contrato com a T-55). Por enquanto só o mínimo: os nomes colados, separados por ";" ou por
 * linha (`nomesDeArquivos`, T-38). A T-55 troca este conteúdo pela caixa completa (selecionar, arrastar, ler as
 * páginas e as palavras), sempre pelo `useFormularioOrcamento()`.
 */
export function SecaoArquivos({ indice }: { indice: number }) {
  const { estado, alterar, somenteLeitura, registrarCampo } = useFormularioOrcamento()
  const item = estado.orc.itens[indice]
  const nomes = item?.arquivos.map((a) => a.nome) ?? []
  const [texto, setTexto] = useState(() => nomes.join('\n'))

  // Nomes trocados por fora (rascunho recuperado, "Igualar à opção 1"): a caixa acompanha.
  const chave = nomes.join('\n')
  useEffect(() => {
    setTexto((atual) => (mesmaLista(nomesDeArquivos(atual), chave ? chave.split('\n') : []) ? atual : chave))
  }, [chave])

  if (!item) return null
  const video = item.servico === 'video'
  return (
    <CampoAreaTexto
      rotulo={video ? 'Vídeo(s)' : 'Arquivo(s) *'}
      largura="linha"
      rows={Math.min(6, Math.max(2, nomes.length + 1))}
      title="Um nome por linha, ou separados por ponto e vírgula"
      value={texto}
      readOnly={somenteLeitura}
      {...registrarCampo({ nome: 'nomesArquivos', item: indice })}
      onChange={(e) => {
        const t = e.target.value
        setTexto(t)
        alterar((x, ctx) => colarNomesDosArquivos(x, indice, t, ctx))
      }}
    />
  )
}
