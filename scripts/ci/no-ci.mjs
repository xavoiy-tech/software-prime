// Único ponto em que os comandos de dados inventados olham o ambiente do processo (T-187): só a marca CI=true, que o
// GitHub Actions põe em todo passo. O endereço e as chaves continuam vindo só do arquivo .env.homologacao (T-107); a
// trava (scripts/dados-teste/trava.mjs) recebe esta marca por parâmetro e segue pura.
import { env } from 'node:process'

/** O processo roda no CI do GitHub? */
export const estaNoCi = () => env.CI === 'true'
