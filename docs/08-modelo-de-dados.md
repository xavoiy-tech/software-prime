# 08. Modelo de dados (protótipo)

> Modelo oficial: ver docs/14.

O protótipo usa um banco de documentos (coleções de JSON). Abaixo está a estrutura real, que é a do arquivo de exportação. No sistema oficial, recomenda-se um banco **relacional** (PostgreSQL) com tabelas para pedidos, itens, processos, partes, pagamentos, clientes, pessoas e avisos. Os campos abaixo servem de guia para a migração.

## Arquivo de exportação (`dados/prime-dados-AAAA-MM-DD.json`)
```json
{
  "exportadoEm": "ISO",
  "contagem": { "pedidos": 0, "clientes": 0, "pessoas": 0, "avisos": 0 },
  "config": {
    "equipe":   { "pessoas": [ /* Pessoa */ ] },
    "contador": { "orc": 34395, "job": 21465, "livres_orc": [], "livres_job": [] },
    "precos":   { "apostila": 164.14, "recFirma": 8.94 }
  },
  "clientes": [ /* Cliente */ ],
  "pedidos":  [ /* Pedido (orçamento ou job) */ ],
  "avisos":   [ /* Aviso */ ]
}
```

## Pedido (orçamento e job são o mesmo registro)
| Campo | Descrição |
|---|---|
| `id` | Identificador. |
| `numero` | Nº do orçamento (string). |
| `job` | Nº do job (string), só depois de aprovado. |
| `status` | `orcamento`, `aprovado`, `entregue` (liberado), `recusado` (arquivado) ou `cancelado`. |
| `rascunho` | Salvo incompleto. |
| `importado` | Veio das planilhas antigas. |
| `clienteId`, `clienteNome`, `clienteTipo`, `contato` | Cliente e solicitante. |
| `consultor`, `coordenador` | IDs de pessoa (ex.: `pleo`, `pfer`). |
| `canal`, `criadoEm`, `recebidoEm`, `enviadoEm`, `aprovadoEm`, `recusadoEm`, `entregueEm`, `atualizadoEm` | Datas. |
| `itens[]` | Ver Item. |
| `servico`, `servicos[]`, `de`, `para`, `palavras`, `arquivos`, `paginas`, `formatacao`, `entrega`, `tj` | Campos-resumo derivados dos itens. |
| `moeda` | `BRL` (desde 09/12/2026, T-140, só reais; no protótipo era `BRL` ou `USD`). |
| `qtd`, `preco`, `unidade` | Legado (antes dos itens). |
| `urgente`, `urgPct` | Taxa de urgência. |
| `dscTipo` (`pct`/`valor`), `dscPct`, `desconto` | Desconto. |
| `bv`, `bvTipo`, `bvVal` | Bonificação. |
| `valMin`, `semMin` | Valor mínimo aplicado / dispensado. |
| `totalSist`, `totalMan` | Total calculado / total digitado (este prevalece). |
| `opcoes`, `opcMesmo`, `opcEscolhida`, `valArq` | Opções alternativas; valor por arquivo. |
| `cond` | `{ modo, cpgTxt, dias, doc, dfm }`: condição de pagamento. |
| `formaPag`, `obs`, `obsFat` | Pagamento e observações. |
| `prazo`, `prazoHora`, `prazoCli`, `prazoTipo` (`Ideal`/`Fatal`), `pzModo` (`ideal`/`fatal`/`data`), `pzDias`, `pzCliDias`, `pzMan` | Prazo. |
| `prazoHist[]` | `{ de, deH, para, paraH, motivo, por, aut, em, recusado? }`. |
| `pzReq` | Pedido de alteração de prazo pendente `{ para, hora, motivo, por }`. |
| `procs[]` | Ver Processo. |
| `alc` | A alocar. |
| `stby`, `stbyMotivo`, `stbyDesde`, `stbyHist[]` | Stand by (`{ de, ate, motivo, dias }`). |
| `pronto`, `prontoEm` | Disponível para liberar. |
| `previa`, `valRevisto` | Orçamento prévio e revisão de valor. |
| `orgRenomeado`, `pastaTransferida` | Checagens da aprovação. |
| `pagamentos[]` | `{ valor, data, … }`. |
| `fin` | `{ doc, emissao, venc }`: nota/fatura. |
| `pc` | Pedido de compra do cliente. |
| `orcSnap` | Cópia do orçamento no momento da aprovação. |

## Item (`itens[]`)
`servico`, `de`, `deMais` (idioma extra na mesma origem), `para`, `paras[]`, `desc` (nomes dos arquivos separados por `;`), `arquivos`, `arqPags[]` (`{ nome, pags, scan, imgs, dur }`), `arqPal[]` (`{ nome, pal }`), `palavras`, `paginas`, `imagens`, `formatacao`, `fmtPreco`, `fmtTodos`, `fmtArqs`, `un`, `qtd`, `preco`, `precoAutoV`, `precosL[]` (preço por destino), `taxasArq[]`, `semTaxa`, `entrega`, `envio`, `envDias`, `cdtDias`, `apoDias`, `recDias`, `xCdt`, `xApo`, `xRec`, `xTaxa`, `xEnvio`, `legenda`, `legTipo`, `legOrd`, `mesmo`, `etapa` (1 ou 2 na versão dupla), `dupla` (id do par), `direto`, `cots` (por destino: `{ forn, valor, prazo, pct, estimado }`), `tj`, `tjDe`, `tjAte`, `tjLivro`, `pzDias`, `prazoOpc`.

## Processo (`procs[]`)
`cod`, `it`, `lg`, `exec`, `prazo`, `hora`, `feito`, `feitoEm`, `feitoTs`, `iniciado`, `pausado`, `pal`, `palArqs[]` (`{ arq, pal }`), `palContadas`, `docs`, `custoMan`, `pago`, `pagoEm`, `par`, `revFin`, `ext`, `partes[]` (`{ arqs, exec, prazo, hora, feito, feitoEm, feitoTs, iniciado, pausado, pal, palArqs, palContadas }`).

## Cliente (`clientes`)
Os nomes exatos dos campos de cliente devem ser conferidos no arquivo exportado. O conteúdo é este:
`id`, `nome`, `tipo` (Pessoa física, Pessoa jurídica, Agência, Empresa estrangeira), `email`, `tel`, `solicitantes[]`, `atendente` (consultor), `desde`, `moeda`, condição de pagamento (`cond`/`cpg`), `formaPag`, `docF` (tipo de documento fiscal), `valMin` (valor mínimo por orçamento), `urg` (taxa de urgência padrão), preços por serviço e par (`regras`), `bvTipo`, `bvVal`, `obs`, `follow`, `followDias` (follow-up comercial, padrão 30 dias), `status`, `atualizadoEm`.

## Pessoa (`config.equipe.pessoas`)
Ver `docs/06`.

## Aviso (`avisos`)
`tipo` (`disp` = etapa disponível, `prio` = prioridade, `pausa`, `pronto` = pode ser entregue, `faturar`, `aprovado`, `pzReq`, `pzResp`), `para` (`exec`, `comercial`, `fin`, `consultor`, `coord`), `exec`, `cons`, `pedidoId`, `job`, `cliente`, `cod`, `docs[]`, `txt`, `valor`, `por`, `em`, `lido`.

## Histórico das planilhas (`dados/historico_planilhas.json`)
Lista de jobs antigos em formato compacto, por exemplo `{ j: "22933_33593 - Concremat", n, o, c, pr: [[cod, executor, INT/EXT]], serv, de, para, pal, fmt, st, ex, pe, co }`. Serve só para consulta (aba Histórico).
