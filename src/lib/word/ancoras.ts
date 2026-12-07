/**
 * Âncoras de cada layout de Word do orçamento (T-66, R6 a R12; protótipo `orcDocXml` l. 1107-1162 e `orcDocXmlF`
 * l. 1168-1199): textos de `w:t` que o preenchimento procura no modelo. O envio de um modelo novo em Configurações
 * recusa o arquivo que não tem todos (conferirModelo). A parte B (preenchimento) usa a mesma lista.
 */
import type { ModeloWord } from '@/domain/configuracao'

export interface Ancora {
  /** Como aparece na lista do que falta ("Este arquivo não é o modelo de orçamento. Falta: ..."). */
  descricao: string
  /** O texto de um `w:t` do modelo é esta âncora? */
  acha: (texto: string) => boolean
}

const exato = (texto: string): Ancora => ({ descricao: `"${texto.trim()}"`, acha: (t) => t === texto })
const comeca = (inicio: string): Ancora => ({ descricao: `"${inicio}…"`, acha: (t) => t.startsWith(inicio) })

/** Data do modelo padrão ("29 de novembro de 2026"), trocada pela data por extenso do orçamento. */
const DATA_POR_EXTENSO: Ancora = {
  descricao: 'a data por extenso',
  acha: (t) => /^\d{1,2} de [a-zç]+ de \d{4}$/.test(t),
}

/** Parágrafo depois do qual vêm o nome e o cargo de quem assina (R4), nos dois modelos. */
export const ANCORA_ASSINATURA = 'Atenciosamente,'

export const ANCORAS: Record<ModeloWord, readonly Ancora[]> = {
  padrao: [
    exato('Número do Orçamento'),
    DATA_POR_EXTENSO,
    exato('Nome do Solicitante '),
    comeca('[Se for pessoa física'),
    exato('Nome da Empresa'),
    comeca('Especificar se é'),
    exato('[informar idioma 1]'),
    exato('[informar idioma '),
    exato('⇢'),
    exato('Quantidade de arquivos:'),
    exato('[informar quantidade de arquivos]'),
    exato('[colocar os nomes dos arquivos'),
    exato('Se tradução/versão simples em PDF ou imagem não editável:'),
    exato('Editoração'),
    exato('Não aplicável'),
    exato('Se vídeo:'),
    exato('Transcrição de vídeo'),
    exato('Revisão de transcrição de vídeo'),
    exato('SRT'),
    exato('Legenda embutida'),
    exato('Valor total:'),
    exato('Valor total com desconto: '),
    exato('[informar valor'),
    exato('Prazo de entrega:'),
    exato('Condições de pagamento:'),
    exato('Forma de pagamento:'),
  ],
  coordenacao: [
    exato('Número do orçamento'),
    exato('[Data atualizada]'),
    exato('Nome do Cliente'),
    exato('SERVIÇO'),
    exato('IDIOMA 1'),
    exato('IDIOMA '),
    exato('⇢'),
    exato('Quantidade de arquivos:'),
    exato('[NÚMERO DE ARQUIVOS]'),
    exato('[NOMES DOS ARQUIVO ORÇADOS EM LISTA]'),
    exato('Valor:'),
    exato('[INFORMAR]'),
    comeca('Prazo de entrega:'),
    exato('Condições de pagamento:'),
    comeca('Chave PIX'),
  ],
}
