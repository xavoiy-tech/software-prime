import { type FormEvent, useState } from 'react'
import { ROTULO_PERFIL } from '@/app/equipe/rotulos'
import { Botao, CaixaMarcar, CampoSelecao, CampoTexto, GradeFormulario, Janela, useAviso } from '@/app/ui'
import {
  normalizarUsuario,
  type PerfilLogin,
  perfilInicial,
  sugerirUsuario,
  validarSenha,
  validarUsuario,
} from '@/domain/logins'
import { type PessoaAcesso, useAcaoLogin } from '@/lib/logins'

export type ModoFormLogin = 'criar' | 'senha' | 'desativar'

interface Props {
  modo: ModoFormLogin
  pessoa: PessoaAcesso
  aoFechar: () => void
}

const OPCOES_PERFIL = (Object.keys(ROTULO_PERFIL) as PerfilLogin[]).map((p) => ({ valor: p, rotulo: ROTULO_PERFIL[p] }))

const TITULO: Record<ModoFormLogin, string> = {
  criar: 'Criar login',
  senha: 'Redefinir senha',
  desativar: 'Desativar acesso',
}

/** Criar login, redefinir senha ou confirmar a desativação. A validação repete a do servidor. */
export function FormLogin({ modo, pessoa, aoFechar }: Props) {
  const { avisar } = useAviso()
  const acao = useAcaoLogin()
  // Já vem sugerido pelo nome ("Bruno Exemplo" → "bruno.exemplo"); a coordenação pode trocar.
  const [usuario, setUsuario] = useState(() => (modo === 'criar' ? sugerirUsuario(pessoa.nome) : ''))
  const [perfil, setPerfil] = useState<PerfilLogin>(() => perfilInicial(pessoa.perfil, pessoa.funcao))
  const [senha, setSenha] = useState('')
  const [mostrar, setMostrar] = useState(false)
  const [erroUsuario, setErroUsuario] = useState<string | null>(null)
  const [erroSenha, setErroSenha] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)

  // Espaço digitado: a mensagem com o usuário corrigido aparece na hora. Com mensagem já na tela,
  // ela acompanha a digitação e some quando o usuário fica válido.
  function trocarUsuario(valor: string) {
    setUsuario(valor)
    setErroUsuario(/\s/.test(valor.trim()) || erroUsuario ? validarUsuario(valor) : null)
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    const eu = modo === 'criar' ? validarUsuario(usuario) : null
    const es = modo === 'desativar' ? null : validarSenha(senha)
    setErroUsuario(eu)
    setErroSenha(es)
    if (eu || es) return

    setOcupado(true)
    const falha =
      modo === 'criar'
        ? await acao({ acao: 'criar', pessoa_id: pessoa.id, usuario: normalizarUsuario(usuario), perfil, senha })
        : modo === 'senha'
          ? await acao({ acao: 'redefinir_senha', pessoa_id: pessoa.id, senha })
          : await acao({ acao: 'desativar', pessoa_id: pessoa.id })
    setOcupado(false)
    if (falha) {
      setErro(falha)
      return
    }
    setSenha('')
    avisar(modo === 'criar' ? 'Login criado' : modo === 'senha' ? 'Senha redefinida' : 'Acesso desativado')
    aoFechar()
  }

  return (
    <Janela aberta aoFechar={aoFechar} titulo={`${TITULO[modo]} · ${pessoa.nome}`}>
      <form className="ficha" onSubmit={enviar} noValidate autoComplete="off">
        {modo === 'desativar' ? (
          <p>Desativar o acesso de {pessoa.nome}?</p>
        ) : (
          <GradeFormulario>
            {modo === 'criar' && (
              <>
                <CampoTexto
                  rotulo="Usuário"
                  largura="dupla"
                  value={usuario}
                  onChange={(e) => trocarUsuario(e.target.value)}
                  erro={erroUsuario}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  autoFocus
                />
                <CampoSelecao
                  rotulo="Perfil"
                  opcoes={OPCOES_PERFIL}
                  value={perfil}
                  onChange={(e) => setPerfil(e.target.value as PerfilLogin)}
                />
              </>
            )}
            <CampoTexto
              rotulo={modo === 'criar' ? 'Senha' : 'Nova senha'}
              tipo={mostrar ? 'text' : 'password'}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              erro={erroSenha}
              autoComplete="new-password"
              autoCapitalize="none"
              spellCheck={false}
              required
              autoFocus={modo === 'senha'}
            />
            <CaixaMarcar rotulo="Mostrar" checked={mostrar} onChange={(e) => setMostrar(e.target.checked)} />
          </GradeFormulario>
        )}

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
          <Botao variante={modo === 'desativar' ? 'perigo' : 'primario'} type="submit" disabled={ocupado}>
            {modo === 'desativar' ? 'Desativar' : 'Salvar'}
          </Botao>
        </div>
      </form>
    </Janela>
  )
}
