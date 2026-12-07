// Prova de que o teste de permissões não grava (T-114). A contagem de auditoria dos logins rls.* também sobe com
// gravações de OUTRO processo que usa os mesmos logins ao mesmo tempo (os `teste:concorrencia-*`, por exemplo), e a
// auditoria não diz de qual execução veio a linha. Quem grava é o teste? Então grava de novo quando os casos são
// repetidos. Por isso: contagem mudou, espera e repete todos os casos numa janela nova; só passa se uma janela
// inteira terminar sem nenhuma linha nova. Gravação detectada pela própria operação (`gravou`) nunca é repetida.

export const TENTATIVAS = 4
export const ESPERA_MS = 20000

/**
 * @param {{
 *   antes: number,                    contagem feita antes da primeira rodada (que já aconteceu)
 *   contar: () => Promise<{ total?: number, erro?: string }>,
 *   repetir: () => Promise<void>,     roda de novo todos os casos
 *   gravou: () => boolean,            alguma operação do teste gravou?
 *   esperar: () => Promise<void>,
 *   tentativas?: number               total de janelas, contando a primeira
 * }} p
 * @returns {Promise<string | null>} nulo = nada gravado; texto = o problema
 */
export async function conferirNadaGravado({ antes, contar, repetir, gravou, esperar, tentativas = TENTATIVAS }) {
  const GRAVOU = 'uma escrita de teste foi GRAVADA (veja os problemas acima)'
  let inicio = antes
  for (let janela = 1; ; janela++) {
    if (gravou()) return GRAVOU
    const fim = await contar()
    if (fim.erro) return fim.erro
    if (fim.total === inicio) return null
    if (janela >= tentativas) {
      return `linhas de auditoria dos logins rls.*: subiram em ${tentativas} rodadas seguidas (a última: eram ${inicio}, agora ${fim.total})`
    }
    await esperar()
    const novo = await contar()
    if (novo.erro) return novo.erro
    inicio = novo.total
    await repetir()
  }
}
