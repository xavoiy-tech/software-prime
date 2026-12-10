import { CaixaMarcar, CampoValor, type Coluna, Tabela } from '@/app/ui'
import { formatarDinheiro } from '@/domain/formato'
import {
  FRASE_PARCELAS_NO_JOB,
  marcarParcelasCombinadas,
  mudarParcelaCombinada,
  parcelasEstaoMarcadas,
  parcelasSoParaLer,
  prazosParaCombinar,
  resumoDaUltimaParcela,
} from '@/domain/orcamento/formularioParcelas'
import { totalDaTela } from '@/domain/orcamento/valoresDaTela'
import { MSG_PARCELAS } from '@/domain/parcelas'
import { useFormularioOrcamento } from '../ProvedorDoFormulario'

interface LinhaDaParcela {
  numero: number
  dias: number
  ultima: boolean
}

/**
 * Parcelas combinadas no orçamento (T-83 B5-3): a caixa "Valores diferentes em cada parcela" só aparece quando a
 * condição tem parcelas, o cliente não é pessoa física e o orçamento é comum. Desmarcada, nada é gravado e valem as
 * parcelas iguais. Marcada, o consultor digita o valor de cada parcela menos a última, que mostra o que sobra.
 */
export function ParcelasDoOrcamento() {
  const { estado, alterar, calculo, cadastros, somenteLeitura } = useFormularioOrcamento()
  const prazos = prazosParaCombinar(estado, cadastros)
  if (!prazos) return null
  const marcada = parcelasEstaoMarcadas(estado, cadastros)
  // Só leitura (aprovado, financeiro) ou depois de "Recebi o documento final" (esse salvar não grava parcelas).
  const soLer = parcelasSoParaLer(estado, somenteLeitura)
  const docFinal = estado.documentoFinal !== null
  if (soLer && !marcada && !docFinal) return null

  const { orc } = estado
  const t = totalDaTela(estado, calculo)
  const comOpcoes = t.opcoes.length > 0
  const totais = comOpcoes
    ? t.opcoes.map((o, i) => ({ rotulo: `Opção ${i + 1}`, total: o.valor }))
    : [{ rotulo: '', total: t.total }]
  const { opcoes: ultimas, avisos } = resumoDaUltimaParcela(marcada ? orc.parcelas : [], totais, comOpcoes)
  const sobras = ultimas.flatMap((u) => (u.valor === null ? [] : [{ rotulo: u.rotulo, valor: u.valor }]))
  const textoDaUltima = comOpcoes
    ? sobras.map((u) => `${u.rotulo} ${formatarDinheiro(u.valor, orc.moeda)}`).join(' · ')
    : sobras[0]
      ? formatarDinheiro(sobras[0].valor, orc.moeda)
      : ''
  const comZero = marcada && orc.parcelas.some((p) => p.valor === 0)

  const linhas: LinhaDaParcela[] = prazos.map((dias, i) => ({ numero: i + 1, dias, ultima: i === prazos.length - 1 }))
  const colunas: Coluna<LinhaDaParcela>[] = [
    { id: 'parcela', titulo: 'Parcela', celula: (l) => `${l.numero}ª` },
    { id: 'prazo', titulo: 'Prazo', celula: (l) => `${l.dias} dias` },
    {
      id: 'valor',
      titulo: 'Valor',
      numerica: true,
      celula: (l) =>
        l.ultima ? (
          <span className="num">{textoDaUltima}</span>
        ) : (
          <CampoValor
            disabled={soLer}
            rotulo={<span className="so-leitor">{`Valor da ${l.numero}ª parcela`}</span>}
            centavos={orc.parcelas[l.numero - 1]?.valor ?? null}
            aoMudar={(centavos, valido) => {
              if (valido) alterar((x) => mudarParcelaCombinada(x, l.numero, centavos))
            }}
          />
        ),
    },
  ]

  return (
    <div className="orc-ajuste">
      {!docFinal && (
        <CaixaMarcar
          rotulo="Valores diferentes em cada parcela"
          checked={marcada}
          onChange={(e) => {
            const marcar = e.target.checked
            alterar((x) => marcarParcelasCombinadas(x, marcar, cadastros))
          }}
        />
      )}
      {docFinal && <p className="nota">{FRASE_PARCELAS_NO_JOB}</p>}
      {marcada && (
        <>
          <Tabela colunas={colunas} linhas={linhas} chave={(l) => String(l.numero)} vazio="" empilhar={false} />
          {comZero && <p className="erro">{MSG_PARCELAS.maiorQueZero}</p>}
          {avisos.map((a) => (
            <p key={a} className="aviso-texto">
              {a}
            </p>
          ))}
        </>
      )}
    </div>
  )
}
