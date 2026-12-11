import { type ReactNode, useRef, useState } from 'react'
import { Botao, type Coluna, Tabela, useAviso } from '@/app/ui'
import { situacaoDoModelo } from '@/domain/modelosWord'
import {
  baixarDoBucket,
  type ModeloDocumento,
  mensagemDeErroDoEnvio,
  useEnviarAssinatura,
  useEnviarModelo,
  useRemoverAssinatura,
} from '@/lib/modelosWord'

// Modelos de Word e imagem da assinatura em Configurações (T-66, parte A). Cada botão age na hora (não depende do
// Salvar da tela): o arquivo é conferido no navegador, enviado ao bucket privado e ligado ao modelo ou ao consultor.

const ACEITA_DOCX = '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const ACEITA_IMAGEM = '.png,.jpg,.jpeg,image/png,image/jpeg'

/** Botão de linha que abre a escolha de um arquivo. */
function BotaoArquivo({
  aceita,
  desabilitado,
  aoEscolher,
  children,
}: {
  aceita: string
  desabilitado: boolean
  aoEscolher: (arquivo: File) => void
  children: ReactNode
}) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <Botao tamanho="linha" disabled={desabilitado} onClick={() => ref.current?.click()}>
        {children}
      </Botao>
      <input
        ref={ref}
        type="file"
        accept={aceita}
        hidden
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const arquivo = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (arquivo) aoEscolher(arquivo)
        }}
      />
    </>
  )
}

export function BlocoModelosWord({ modelos }: { modelos: ModeloDocumento[] }) {
  const { avisar, avisarErro } = useAviso()
  const enviar = useEnviarModelo()
  const [baixando, setBaixando] = useState<string | null>(null)

  async function trocar(modelo: ModeloDocumento, arquivo: File) {
    try {
      await enviar.mutateAsync({ codigo: modelo.codigo, arquivo })
      avisar('Modelo enviado')
    } catch (erro) {
      avisarErro(mensagemDeErroDoEnvio(erro))
    }
  }

  async function baixar(modelo: ModeloDocumento) {
    if (!modelo.arquivoPath) return
    setBaixando(modelo.codigo)
    try {
      await baixarDoBucket(modelo.arquivoPath, modelo.nomeArquivo ?? `Modelo ${modelo.nome}.docx`)
    } catch {
      avisarErro('Não foi possível baixar. Tente de novo.')
    } finally {
      setBaixando(null)
    }
  }

  const colunas: Coluna<ModeloDocumento>[] = [
    { id: 'modelo', titulo: 'Modelo', celula: (m) => <b>{m.nome}</b> },
    { id: 'situacao', titulo: 'Arquivo', celula: (m) => situacaoDoModelo(m.enviadoEm) },
    {
      id: 'acoes',
      titulo: '',
      largura: '1%',
      celula: (m) => (
        <span className="acoes-linha">
          {m.arquivoPath && (
            <Botao tamanho="linha" disabled={baixando === m.codigo} onClick={() => baixar(m)}>
              Baixar
            </Botao>
          )}
          <BotaoArquivo aceita={ACEITA_DOCX} desabilitado={enviar.isPending} aoEscolher={(a) => trocar(m, a)}>
            {m.arquivoPath ? 'Trocar' : 'Enviar'}
          </BotaoArquivo>
        </span>
      ),
    },
  ]

  return (
    <section className="card bloco">
      <h3>Modelos de Word</h3>
      <Tabela colunas={colunas} linhas={modelos} chave={(m) => m.codigo} vazio="Nenhum modelo cadastrado." />
    </section>
  )
}

/** Célula "Assinatura" da tabela de consultores: Enviar, ou Trocar e Remover. */
export function AcoesAssinatura({ pessoaId, nome, temImagem }: { pessoaId: string; nome: string; temImagem: boolean }) {
  const { avisar, avisarErro } = useAviso()
  const enviar = useEnviarAssinatura()
  const remover = useRemoverAssinatura()
  const ocupado = enviar.isPending || remover.isPending

  async function escolher(arquivo: File) {
    try {
      await enviar.mutateAsync({ pessoaId, arquivo })
      avisar(`Assinatura de ${nome} enviada`)
    } catch (erro) {
      avisarErro(mensagemDeErroDoEnvio(erro))
    }
  }

  async function tirar() {
    try {
      await remover.mutateAsync(pessoaId)
      avisar(`Assinatura de ${nome} removida`)
    } catch (erro) {
      avisarErro(mensagemDeErroDoEnvio(erro))
    }
  }

  return (
    <span className="acoes-linha">
      <BotaoArquivo aceita={ACEITA_IMAGEM} desabilitado={ocupado} aoEscolher={escolher}>
        {temImagem ? 'Trocar' : 'Enviar'}
      </BotaoArquivo>
      {temImagem && (
        <Botao tamanho="linha" disabled={ocupado} onClick={tirar}>
          Remover
        </Botao>
      )}
    </span>
  )
}
