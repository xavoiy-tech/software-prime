// Prova de que o teste de permissões não grava (T-114). A contagem de auditoria dos logins rls.* também sobe com
// gravações de OUTRO processo que usa os mesmos logins ao mesmo tempo (os `teste:concorrencia-*`, por exemplo), e a
// auditoria não diz de qual execução veio a linha. Por isso: contagem mudou, avisa, espera e repete todos os casos
// numa janela nova; só passa se uma janela inteira terminar sem nenhuma linha nova e sem nenhum problema na repetição
// (caso que não chegou a rodar não prova nada). Gravação detectada pela própria operação (`gravou`) nunca é repetida.
//
// LIMITAÇÃO: a repetição só pega gravação do teste que acontece de novo. Uma gravação que só acontece na primeira
// chamada (marcar, arquivar), por função que devolve o valor esperado, é indistinguível de gravação de fora e passa,
// só com o aviso. Contra isso: a lista das funções sem `semSucesso` é fechada em gravacao.test.mjs (quem entra nela
// não pode gravar com os argumentos do caso), e o aviso mostra quantas linhas apareceram e em quais tabelas.

export const TENTATIVAS = 4
export const ESPERA_MS = 20000

/**
 * @param {{
 *   antes: number,                    contagem feita antes da primeira rodada (que já aconteceu)
 *   contar: () => Promise<{ total?: number, erro?: string }>,
 *   repetir: () => Promise<string[]>, roda de novo todos os casos e devolve os problemas
 *   gravou: () => boolean,            alguma operação do teste gravou?
 *   avisar: (linhasNovas: number) => Promise<void>,   chamado sempre que a contagem mudou
 *   esperar: () => Promise<void>,
 *   tentativas?: number               total de janelas, contando a primeira
 * }} p
 * @returns {Promise<string | null>} nulo = nada gravado; texto = o problema
 */
export async function conferirNadaGravado({
  antes,
  contar,
  repetir,
  gravou,
  avisar,
  esperar,
  tentativas = TENTATIVAS,
}) {
  const GRAVOU = 'uma escrita de teste foi GRAVADA (veja os problemas acima)'
  let inicio = antes
  for (let janela = 1; ; janela++) {
    if (gravou()) return GRAVOU
    const fim = await contar()
    if (fim.erro) return fim.erro
    if (fim.total === inicio) return null
    await avisar(fim.total - inicio)
    if (janela >= tentativas) {
      return `linhas de auditoria dos logins rls.*: subiram em ${tentativas} rodadas seguidas (a última: eram ${inicio}, agora ${fim.total})`
    }
    await esperar()
    const novo = await contar()
    if (novo.erro) return novo.erro
    inicio = novo.total
    const problemas = await repetir()
    if (gravou()) return GRAVOU
    if (problemas.length) {
      return `a repetição dos casos falhou, então não prova que nada foi gravado:\n${problemas.join('\n')}`
    }
  }
}
