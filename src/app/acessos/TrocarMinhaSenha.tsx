import { type FormEvent, useState } from 'react'
import { Botao, CaixaMarcar, CampoTexto, GradeFormulario, Janela, useAviso } from '@/app/ui'
import { validarTrocaDaPropriaSenha } from '@/domain/logins'
import { useAcaoLogin } from '@/lib/logins'

/**
 * "Trocar minha senha" (T-152 C4): qualquer pessoa com acesso troca a própria senha, informando a atual. A Edge
 * Function `logins` confere a senha atual no servidor e troca só a do próprio login. Não aparece no "Ver como" (lá a
 * gravação também é bloqueada, `src/domain/verComo.ts`). A validação repete a do servidor.
 */
export function TrocarMinhaSenha({ aoFechar }: { aoFechar: () => void }) {
  const { avisar } = useAviso()
  const acao = useAcaoLogin()
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [erroAtual, setErroAtual] = useState<string | null>(null)
  const [erroNova, setErroNova] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    const erros = validarTrocaDaPropriaSenha(atual, nova)
    setErroAtual(erros?.atual ?? null)
    setErroNova(erros?.nova ?? null)
    if (erros) return

    setOcupado(true)
    const falha = await acao({ acao: 'trocar_minha_senha', senha_atual: atual, senha: nova })
    setOcupado(false)
    if (falha) {
      setErro(falha)
      return
    }
    setAtual('')
    setNova('')
    avisar('Senha trocada')
    aoFechar()
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo="Trocar minha senha">
      <form className="ficha" onSubmit={enviar} noValidate autoComplete="off">
        <GradeFormulario>
          <CampoTexto
            rotulo="Senha atual"
            tipo={mostrar ? 'text' : 'password'}
            value={atual}
            onChange={(e) => setAtual(e.target.value)}
            erro={erroAtual}
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            required
            autoFocus
          />
          <CampoTexto
            rotulo="Nova senha"
            tipo={mostrar ? 'text' : 'password'}
            value={nova}
            onChange={(e) => setNova(e.target.value)}
            erro={erroNova}
            autoComplete="new-password"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
          <CaixaMarcar rotulo="Mostrar" checked={mostrar} onChange={(e) => setMostrar(e.target.checked)} />
        </GradeFormulario>

        {erro && (
          <p className="erro" role="alert">
            {erro}
          </p>
        )}

        <div className="ficha-acoes">
          <span className="espaco" />
          <Botao onClick={aoFechar} disabled={ocupado}>
            Cancelar
          </Botao>
          <Botao variante="primario" type="submit" disabled={ocupado}>
            Salvar
          </Botao>
        </div>
      </form>
    </Janela>
  )
}
