import { useState } from 'react'
import { ROTULO_PERFIL, SEM_ACESSO } from '@/app/equipe/rotulos'
import { falhouAoCarregar } from '@/app/orcamentos/formulario/carregamento'
import { Botao, Carregando, type Coluna, Etiqueta, FalhaAoCarregar, Tabela, useAviso } from '@/app/ui'
import { acoesDeAdmin, podeMexerNoAcesso, type SituacaoLogin, situacaoLogin, textoSenhaTrocada } from '@/domain/logins'
import { useAuth } from '@/lib/auth'
import { type PessoaAcesso, useAcaoLogin, useAcessos } from '@/lib/logins'
import { FormAdmin, type ModoFormAdmin } from './FormAdmin'
import { FormLogin, type ModoFormLogin } from './FormLogin'

// "Sem acesso" quer dizer uma coisa só, como na Equipe: sem perfil gravado (coluna Perfil).
// A Situação fala do login.
const ROTULO_SITUACAO: Record<SituacaoLogin, string> = {
  ativo: 'Ativo',
  desativado: 'Desativado',
  sem_login: 'Sem login',
  sem_perfil: 'Sem perfil',
}

/**
 * Acessos (só coordenação; a rota nem existe para os outros perfis): criar o login de uma
 * pessoa da equipe, redefinir a senha e desativar ou reativar o acesso. O admin (T-182) também
 * marca outros admins e muda o e-mail de recuperação dos outros. A garantia é no servidor
 * (Edge Function `logins` e banco); esconder a tela e os botões é só conveniência.
 */
export function Acessos() {
  const { pessoa: eu } = useAuth()
  const { avisar, avisarErro } = useAviso()
  const pessoas = useAcessos()
  const acao = useAcaoLogin()
  const [aberto, setAberto] = useState<{ modo: ModoFormLogin; pessoa: PessoaAcesso } | null>(null)
  const [abertoAdmin, setAbertoAdmin] = useState<{ modo: ModoFormAdmin; pessoa: PessoaAcesso } | null>(null)
  const [reativando, setReativando] = useState<string | null>(null)

  // Só a falta do dado tira a tela (e a janela de login junto); releitura que falha vira aviso (T-131).
  if (falhouAoCarregar([pessoas])) return <FalhaAoCarregar mensagem="Não foi possível carregar a equipe." />
  if (!pessoas.data || !eu) return <Carregando />

  async function reativar(p: PessoaAcesso) {
    setReativando(p.id)
    const falha = await acao({ acao: 'reativar', pessoa_id: p.id })
    setReativando(null)
    if (falha) avisarErro(falha)
    else avisar('Acesso reativado')
  }

  const colunas: Coluna<PessoaAcesso>[] = [
    { id: 'num', titulo: 'Nº', largura: '60px', celula: (p) => p.num ?? '—' },
    {
      id: 'nome',
      titulo: 'Nome',
      celula: (p) => (
        <>
          <b>{p.nome}</b>
          {p.id === eu.id && (
            <>
              {' '}
              <Etiqueta tom="ok">você</Etiqueta>
            </>
          )}
          {p.admin && (
            <>
              {' '}
              <Etiqueta>admin</Etiqueta>
            </>
          )}
        </>
      ),
    },
    { id: 'usuario', titulo: 'Usuário', celula: (p) => (p.user_id ? (p.usuario ?? '—') : '—') },
    {
      id: 'perfil',
      titulo: 'Perfil',
      // O mesmo da coluna Acesso da Equipe: o perfil gravado ou "Sem acesso".
      celula: (p) => (p.perfil ? ROTULO_PERFIL[p.perfil] : SEM_ACESSO),
    },
    {
      id: 'email_login',
      titulo: 'E-mail de recuperação',
      celula: (p) => (p.user_id && p.email_login ? p.email_login : '—'),
    },
    {
      id: 'situacao',
      titulo: 'Situação',
      celula: (p) => {
        const s = situacaoLogin(p)
        // Última troca de senha (T-152 C2), na linha da pessoa; sem troca, nada.
        const troca = p.user_id ? textoSenhaTrocada(p.senha_redefinida_em, p.senha_redefinida_por_nome) : ''
        return (
          <>
            {s ? ROTULO_SITUACAO[s] : ''}
            {troca && (
              <>
                <br />
                <span className="nota">{troca}</span>
              </>
            )}
          </>
        )
      },
    },
    {
      id: 'acoes',
      titulo: '',
      largura: '1%',
      celula: (p) => {
        const s = situacaoLogin(p)
        const deAdmin = acoesDeAdmin(eu, p)
        // Na linha de um admin, só outro admin redefine a senha, desativa ou reativa (o servidor também recusa).
        const mexe = podeMexerNoAcesso(eu, p)
        if (s === 'sem_login')
          return (
            <Botao tamanho="linha" onClick={() => setAberto({ modo: 'criar', pessoa: p })}>
              Criar login
            </Botao>
          )
        return (
          <span className="acoes-linha">
            {mexe && (
              <Botao tamanho="linha" onClick={() => setAberto({ modo: 'senha', pessoa: p })}>
                Redefinir senha
              </Botao>
            )}
            {mexe && (s === 'ativo' || s === 'sem_perfil') && p.id !== eu.id && (
              <Botao tamanho="linha" onClick={() => setAberto({ modo: 'desativar', pessoa: p })}>
                Desativar
              </Botao>
            )}
            {mexe && s === 'desativado' && (
              <Botao tamanho="linha" disabled={reativando === p.id} onClick={() => reativar(p)}>
                Reativar
              </Botao>
            )}
            {deAdmin.tornarAdmin && (
              <Botao tamanho="linha" onClick={() => setAbertoAdmin({ modo: 'tornar_admin', pessoa: p })}>
                Tornar admin
              </Botao>
            )}
            {deAdmin.tirarAdmin && (
              <Botao tamanho="linha" onClick={() => setAbertoAdmin({ modo: 'tirar_admin', pessoa: p })}>
                Tirar admin
              </Botao>
            )}
            {deAdmin.mudarEmail && (
              <Botao tamanho="linha" onClick={() => setAbertoAdmin({ modo: 'email', pessoa: p })}>
                Mudar e-mail de recuperação
              </Botao>
            )}
          </span>
        )
      },
    },
  ]

  return (
    <>
      <div className="cabecalho-tela">
        <h1>Acessos</h1>
      </div>
      {pessoas.isError && (
        <p className="erro" role="alert">
          Não foi possível atualizar a equipe.
        </p>
      )}
      <section className="card bloco">
        <Tabela colunas={colunas} linhas={pessoas.data} chave={(p) => p.id} vazio="Ninguém cadastrado." />
      </section>
      {aberto && <FormLogin modo={aberto.modo} pessoa={aberto.pessoa} aoFechar={() => setAberto(null)} />}
      {abertoAdmin && (
        <FormAdmin modo={abertoAdmin.modo} pessoa={abertoAdmin.pessoa} aoFechar={() => setAbertoAdmin(null)} />
      )}
    </>
  )
}
