import { type CSSProperties, useState } from 'react'
import {
  Autocompletar,
  Botao,
  CaixaMarcar,
  CampoAreaTexto,
  CampoData,
  CampoSelecao,
  CampoTexto,
  CampoValor,
  type Coluna,
  Etiqueta,
  EtiquetaEtapa,
  EtiquetaStatus,
  GradeFormulario,
  Janela,
  Prazo,
  Tabela,
  useAviso,
} from '@/app/ui'
import {
  CORES_ETAPA,
  CORES_EXECUTOR,
  CORES_STATUS_CONSULTOR,
  CORES_STATUS_ORCAMENTO,
  type SituacaoExecutor,
  type StatusConsultor,
  type StatusOrcamento,
  TOM_FINANCEIRO,
} from '@/domain/cores'
import { formatarDinheiro, type Moeda } from '@/domain/formato'

// Página de amostra (T-22) para a Fernanda aprovar o visual. Só coordenação, fora do menu.
// Todos os dados são inventados.

const HOJE = '2026-12-09'

interface JobFicticio {
  id: string
  numero: string
  cliente: string
  etapa: string
  executor: SituacaoExecutor
  prazo: string | null
  hora?: string
  tipo?: 'fatal' | 'ideal'
  standBy?: boolean
  concluido?: boolean
  centavos: number
  moeda: Moeda
}

const JOBS: JobFicticio[] = [
  {
    id: '1',
    numero: '1001/26',
    cliente: 'Cliente Exemplo Ltda.',
    etapa: 'TRD',
    executor: 'em andamento',
    prazo: '2026-12-07',
    tipo: 'fatal',
    centavos: 123456,
    moeda: 'BRL',
  },
  {
    id: '2',
    numero: '1002/26',
    cliente: 'Empresa Fictícia S.A.',
    etapa: 'PR JUR',
    executor: 'alocar',
    prazo: '2026-12-09',
    hora: '18:00',
    tipo: 'ideal',
    centavos: 98000,
    moeda: 'BRL',
  },
  {
    id: '3',
    numero: '1003/26',
    cliente: 'Grupo Modelo',
    etapa: 'TRD/REV',
    executor: 'na fila',
    prazo: '2026-12-01',
    standBy: true,
    centavos: 45050,
    moeda: 'BRL',
  },
  {
    id: '4',
    numero: '1004/26',
    cliente: 'Associação Teste',
    etapa: 'PRONTO',
    executor: 'concluído',
    prazo: '2026-12-14',
    centavos: 1250000,
    moeda: 'BRL',
  },
  {
    id: '5',
    numero: '1005/26',
    cliente: 'Escritório Amostra',
    etapa: 'LIB',
    executor: 'concluído',
    prazo: '2026-12-03',
    concluido: true,
    centavos: 30000,
    moeda: 'BRL',
  },
  {
    id: '6',
    numero: '1006/26',
    cliente: 'Cliente Exemplo Ltda.',
    etapa: 'REV',
    executor: 'pausado',
    prazo: null,
    centavos: 0,
    moeda: 'BRL',
  },
]

const CLIENTES = [
  'Cliente Exemplo Ltda.',
  'Empresa Fictícia S.A.',
  'Grupo Modelo',
  'Associação Teste',
  'Escritório Amostra',
  'João Fictício',
].map((n) => ({ valor: n, rotulo: n }))

const SOLICITANTES = ['Ana Exemplo', 'Bruno Teste', 'Carla Modelo'].map((n) => ({ valor: n, rotulo: n }))

function TextoExecutor({ situacao }: { situacao: SituacaoExecutor }) {
  const c = CORES_EXECUTOR[situacao]
  const estilo: CSSProperties = { color: c.cor, fontWeight: c.negrito ? 700 : 400 }
  return <span style={estilo}>{situacao}</span>
}

/** Falha de propósito, para conferir o aviso de tela com erro (T-10). */
function ErroSimulado(): never {
  throw new Error('Erro simulado na Vitrine')
}

export function Vitrine() {
  const { avisar } = useAviso()
  const [simularErro, setSimularErro] = useState(false)
  const [janela, setJanela] = useState(false)
  const [cliente, setCliente] = useState('')
  const [solicitante, setSolicitante] = useState('')
  const [valor, setValor] = useState<number | null>(123456)
  const [urgente, setUrgente] = useState(false)

  const colunas: Coluna<JobFicticio>[] = [
    { id: 'job', titulo: 'Job', celula: (j) => <b>{j.numero}</b> },
    { id: 'cliente', titulo: 'Cliente', celula: (j) => j.cliente },
    { id: 'etapa', titulo: 'Etapa', celula: (j) => <EtiquetaEtapa sigla={j.etapa} /> },
    { id: 'executor', titulo: 'Executor', celula: (j) => <TextoExecutor situacao={j.executor} /> },
    {
      id: 'prazo',
      titulo: 'Prazo',
      celula: (j) => (
        <Prazo
          data={j.prazo}
          hora={j.hora}
          tipo={j.tipo}
          standBy={j.standBy}
          motivoStandBy={j.standBy ? 'Aguardando documento do cliente' : undefined}
          concluido={j.concluido}
          hoje={HOJE}
        />
      ),
    },
    { id: 'valor', titulo: 'Valor', numerica: true, celula: (j) => formatarDinheiro(j.centavos, j.moeda) },
    {
      id: 'acao',
      titulo: 'Ação',
      celula: (j) => (
        <Botao tamanho="linha" onClick={() => avisar(`Ação no job ${j.numero}`)}>
          Liberar
        </Botao>
      ),
    },
  ]

  return (
    <div className="vitrine">
      <h1>Vitrine</h1>

      <section className="card">
        <h2>Tabela</h2>
        <Tabela
          colunas={colunas}
          linhas={JOBS}
          chave={(j) => j.id}
          aoClicarLinha={(j) => avisar(`Abrir job ${j.numero}`)}
          vazio="Nenhum job."
        />
      </section>

      <section className="card">
        <h2>Tabela vazia</h2>
        <Tabela colunas={colunas} linhas={[]} chave={(j) => j.id} vazio="Nenhum job em andamento." />
      </section>

      <section className="card">
        <h2>Etapas</h2>
        <div className="linha-pecas">
          {Object.keys(CORES_ETAPA).map((s) => (
            <EtiquetaEtapa key={s} sigla={s} />
          ))}
          <EtiquetaEtapa sigla="REV/FIN" />
          <EtiquetaEtapa sigla="OUTRA" />
        </div>
      </section>

      <section className="card">
        <h2>Status</h2>
        <div className="linha-pecas">
          {(Object.keys(CORES_STATUS_CONSULTOR) as StatusConsultor[]).map((s) => (
            <EtiquetaStatus
              key={s}
              status={s}
              title={s === 'Stand by' ? 'Aguardando documento do cliente' : undefined}
            />
          ))}
        </div>
        <div className="linha-pecas">
          {(Object.keys(CORES_STATUS_ORCAMENTO) as StatusOrcamento[]).map((s) => (
            <EtiquetaStatus key={s} status={s} />
          ))}
        </div>
        <div className="linha-pecas">
          {Object.entries(TOM_FINANCEIRO).map(([s, tom]) => (
            <Etiqueta key={s} tom={tom}>
              {s}
            </Etiqueta>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Botões</h2>
        <div className="linha-pecas">
          <Botao variante="primario" onClick={() => avisar('Salvo')}>
            Salvar
          </Botao>
          <Botao>Cancelar</Botao>
          <Botao variante="perigo">Arquivar</Botao>
          <Botao tamanho="pequeno">Editar</Botao>
          <Botao tamanho="linha">Liberar</Botao>
          <Etiqueta>Etiqueta</Etiqueta>
          <Botao disabled>Indisponível</Botao>
        </div>
      </section>

      <section className="card">
        <h2>Formulário</h2>
        <GradeFormulario>
          <Autocompletar rotulo="Cliente" opcoes={CLIENTES} valor={cliente} aoMudar={setCliente} largura="dupla" />
          <Autocompletar
            rotulo="Solicitante"
            opcoes={SOLICITANTES}
            valor={solicitante}
            aoMudar={setSolicitante}
            abrirAoClicar
            permitirLivre
            vazio="Nenhum cadastrado: digite o nome"
          />
          <CampoValor rotulo="Valor (R$)" centavos={valor} aoMudar={setValor} />
          <CampoData rotulo="Prazo" defaultValue={HOJE} />
          <CampoSelecao
            rotulo="Forma de pagamento"
            opcoes={[
              { valor: 'pix', rotulo: 'Pix' },
              { valor: 'transferencia', rotulo: 'Transferência' },
            ]}
          />
          <CampoTexto rotulo="Referência" erro="Preencha a referência" />
          <CampoAreaTexto rotulo="Observações" largura="linha" />
          <CaixaMarcar rotulo="Urgente" checked={urgente} onChange={(e) => setUrgente(e.target.checked)} />
        </GradeFormulario>
        <p className="campo-rotulo">
          Valor lido: {valor === null ? '—' : formatarDinheiro(valor, 'BRL')} · Cliente: {cliente || '—'} · Solicitante:{' '}
          {solicitante || '—'}
        </p>
      </section>

      <section className="card">
        <h2>Janela e aviso</h2>
        <div className="linha-pecas">
          <Botao onClick={() => setJanela(true)}>Abrir ficha</Botao>
          <Botao onClick={() => avisar('Alterações salvas')}>Mostrar aviso</Botao>
        </div>
      </section>

      <section className="card">
        <h2>Falha</h2>
        <Botao onClick={() => setSimularErro(true)}>Simular erro nesta tela</Botao>
        {simularErro && <ErroSimulado />}
      </section>

      <Janela aberta={janela} aoFechar={() => setJanela(false)} titulo="Job 1001/26">
        <GradeFormulario>
          <CampoTexto rotulo="Cliente" defaultValue="Cliente Exemplo Ltda." largura="dupla" />
          <CampoData rotulo="Prazo" defaultValue="2026-12-07" />
        </GradeFormulario>
        <div className="linha-pecas" style={{ marginTop: 20 }}>
          <Botao
            variante="primario"
            onClick={() => {
              setJanela(false)
              avisar('Salvo')
            }}
          >
            Salvar
          </Botao>
        </div>
      </Janela>
    </div>
  )
}
