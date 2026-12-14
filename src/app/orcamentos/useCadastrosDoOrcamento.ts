import { useMemo } from 'react'
import { hoje } from '@/domain/diasUteis'
import type { PessoaEquipe } from '@/domain/equipe'
import { useAuth } from '@/lib/auth'
import { useClientes, useCondicoesPagamento, useConsultores, useFormasPagamento } from '@/lib/clientes'
import { usePessoas } from '@/lib/equipe'
import { useCalendario } from '@/lib/feriados'
import { useCatalogoDeIdiomas } from '@/lib/listaOrcamentos'
import { useIdiomasDoFormulario, useParametrosDoOrcamento } from '@/lib/orcamentos'
import { usePrecosPadrao } from '@/lib/precosPadrao'
import { falhouAoCarregar } from './formulario/carregamento'
import type { CadastrosDoFormulario } from './formulario/ProvedorDoFormulario'

/**
 * Os cadastros que o formulário do orçamento usa para montar e calcular o pedido (clientes, idiomas, parâmetros,
 * feriados, condições...). Servem também à janela do job, que refaz a conta do pedido ao tirar do job e marca
 * "Cliente aprovou" (T-162 C2). `cad` nulo enquanto algum não chegou.
 */
export function useCadastrosDoOrcamento() {
  const { pessoa } = useAuth()
  const clientes = useClientes()
  const pessoas = usePessoas()
  const consultores = useConsultores()
  const catalogo = useCatalogoDeIdiomas()
  const idiomas = useIdiomasDoFormulario()
  const parametros = useParametrosDoOrcamento()
  const calendario = useCalendario()
  const condicoes = useCondicoesPagamento()
  const formas = useFormasPagamento()
  const precosPadrao = usePrecosPadrao()

  const consultas = [clientes, pessoas, catalogo, idiomas, parametros, condicoes, formas, consultores, precosPadrao]
  // Recarga em segundo plano que falha mantém os dados: só é falha enquanto nada foi lido (R29).
  const falhou = falhouAoCarregar(consultas) || (!!calendario.erro && !calendario.calendario)
  const pronto = consultas.every((c) => c.data !== undefined) && calendario.pronto

  const pessoaId = pessoa?.id ?? null
  const cad = useMemo<Omit<CadastrosDoFormulario, 'cliente'> | null>(() => {
    if (
      !clientes.data ||
      !catalogo.data ||
      !idiomas.data ||
      !parametros.data ||
      !calendario.calendario ||
      !condicoes.data ||
      !formas.data ||
      !consultores.data ||
      !pessoas.data ||
      !precosPadrao.data
    )
      return null
    return {
      precosPadrao: precosPadrao.data,
      clientes: clientes.data,
      catalogo: catalogo.data,
      idiomas: idiomas.data,
      parametros: parametros.data,
      calendario: calendario.calendario,
      condicoes: condicoes.data,
      formas: formas.data,
      consultores: consultores.data,
      pessoas: pessoas.data as PessoaEquipe[],
      eu: pessoaId,
      hoje: hoje(),
    }
  }, [
    clientes.data,
    catalogo.data,
    idiomas.data,
    parametros.data,
    calendario.calendario,
    condicoes.data,
    formas.data,
    consultores.data,
    pessoas.data,
    precosPadrao.data,
    pessoaId,
  ])

  return { cad, falhou, pronto }
}
