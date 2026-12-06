// Testes da guarda de gestao/ (T-108), num repositório git temporário.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { gestaoAlteradoPelaBranch } from './guarda-gestao.mjs'

let dir
// Dentro do pre-commit o git exporta GIT_DIR/GIT_INDEX_FILE: sem limpar, os testes mexeriam no repositório real.
const ambiente = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')))
const git = (...a) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...a], {
    cwd: dir,
    env: ambiente,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
const escreve = (rel, txt) => {
  mkdirSync(join(dir, rel, '..'), { recursive: true })
  writeFileSync(join(dir, rel), txt)
}
const commita = (msg) => {
  git('add', '-A')
  git('commit', '-q', '-m', msg)
}
const verifica = () => gestaoAlteradoPelaBranch(dir, git('merge-base', 'HEAD', 'main'), 'main')

const guardado = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('GIT_')))

beforeEach(() => {
  for (const k of Object.keys(guardado)) delete process.env[k] // a função testada herda o ambiente
  dir = mkdtempSync(join(tmpdir(), 'guarda-gestao-'))
  git('init', '-q', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
  escreve('gestao/PAINEL.md', 'a\nb\nc\n')
  escreve('src/x.ts', '1\n')
  commita('base')
  git('switch', '-q', '-c', 'T-1-teste')
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  Object.assign(process.env, guardado)
})

const mainAvanca = (fn) => {
  git('switch', '-q', 'main')
  fn()
  git('switch', '-q', 'T-1-teste')
}

describe('gestaoAlteradoPelaBranch', () => {
  it('não acusa nada quando a branch não mexeu em gestao/', () => {
    escreve('src/x.ts', '2\n')
    commita('codigo')
    expect(verifica()).toEqual([])
  })

  it('acusa alteração real da branch no painel', () => {
    escreve('gestao/PAINEL.md', 'a\nb\nc\nd\n')
    expect(verifica()).toEqual(['gestao/PAINEL.md'])
  })

  it('acusa arquivo novo criado pela branch em gestao/', () => {
    escreve('gestao/tarefas/T-9.md', 'novo\n')
    git('add', 'gestao/tarefas/T-9.md') // no commit o arquivo já está no stage
    expect(verifica()).toEqual(['gestao/tarefas/T-9.md'])
  })

  it('acusa remoção do painel pela branch', () => {
    git('rm', '-q', 'gestao/PAINEL.md')
    expect(verifica()).toEqual(['gestao/PAINEL.md'])
  })

  it('não acusa a main avançando sem merge', () => {
    mainAvanca(() => {
      escreve('gestao/PAINEL.md', 'a\nb\nc\nmain\n')
      commita('painel na main')
    })
    expect(verifica()).toEqual([])
  })

  it('não acusa merge da main sem conflito (durante e depois)', () => {
    escreve('src/x.ts', '2\n')
    commita('codigo')
    mainAvanca(() => {
      escreve('gestao/PAINEL.md', 'a\nb\nc\nmain\n')
      escreve('gestao/tarefas/T-8.md', 'spec\n')
      commita('painel na main')
    })
    git('merge', '-q', '--no-commit', '--no-ff', 'main')
    expect(verifica()).toEqual([])
    git('commit', '-q', '-m', 'merge')
    expect(verifica()).toEqual([])
  })

  it('não acusa merge com conflito resolvido a favor da main', () => {
    escreve('src/x.ts', '2\n')
    commita('codigo')
    mainAvanca(() => {
      escreve('gestao/PAINEL.md', 'a\nmain\nc\n')
      commita('painel na main')
    })
    // a branch também mexeu na mesma linha (erro dela), gerando conflito
    escreve('gestao/PAINEL.md', 'a\nbranch\nc\n')
    commita('mexeu no painel')
    expect(() => git('merge', '--no-commit', '--no-ff', 'main')).toThrow()
    escreve('gestao/PAINEL.md', 'a\nmain\nc\n')
    git('add', 'gestao/PAINEL.md')
    expect(verifica()).toEqual([])
  })

  it('acusa conflito resolvido com texto que não é da main nem da base', () => {
    mainAvanca(() => {
      escreve('gestao/PAINEL.md', 'a\nmain\nc\n')
      commita('painel na main')
    })
    escreve('gestao/PAINEL.md', 'a\nbranch\nc\n')
    commita('mexeu no painel')
    expect(() => git('merge', '--no-commit', '--no-ff', 'main')).toThrow()
    escreve('gestao/PAINEL.md', 'a\nmisto\nc\n')
    git('add', 'gestao/PAINEL.md')
    expect(verifica()).toEqual(['gestao/PAINEL.md'])
  })

  it('acusa alteração própria feita depois do merge', () => {
    mainAvanca(() => {
      escreve('gestao/PAINEL.md', 'a\nb\nc\nmain\n')
      commita('painel na main')
    })
    git('merge', '-q', '--no-ff', '-m', 'merge', 'main')
    escreve('gestao/PAINEL.md', 'a\nb\nc\nmain\nextra\n')
    expect(verifica()).toEqual(['gestao/PAINEL.md'])
  })
})
