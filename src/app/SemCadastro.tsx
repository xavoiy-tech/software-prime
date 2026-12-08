import { Botao } from '@/app/ui/Botao'
import { Carregando } from '@/app/ui/EstadoDaTela'
import type { Cadastro } from '@/lib/cadastro'

/** Tela de quem tem sessão mas ainda não tem o cadastro na mão. */
export function SemCadastro({ estado, aoTentar }: { estado: Cadastro<unknown>['estado']; aoTentar: () => void }) {
  return (
    <main className="login">
      <section className="card login-card">
        {estado === 'carregando' && <Carregando />}
        {estado === 'falhou' && (
          <>
            <p className="erro">Falha de conexão. Não foi possível carregar o seu cadastro.</p>
            <Botao variante="primario" onClick={aoTentar}>
              Tentar de novo
            </Botao>
          </>
        )}
        {/* Sem pessoa visível: login sem vínculo, pessoa desativada ou acesso desativado (RLS) */}
        {estado === 'lido' && <p>Seu acesso não está ativo. Fale com a coordenação.</p>}
      </section>
    </main>
  )
}
