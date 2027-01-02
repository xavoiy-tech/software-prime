export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      assinaturas_consultores: {
        Row: {
          atualizado_em: string
          cargo: string | null
          criado_em: string
          imagem_assinatura_path: string | null
          modelo_word: string
          pessoa_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cargo?: string | null
          criado_em?: string
          imagem_assinatura_path?: string | null
          modelo_word?: string
          pessoa_id: string
        }
        Update: {
          atualizado_em?: string
          cargo?: string | null
          criado_em?: string
          imagem_assinatura_path?: string | null
          modelo_word?: string
          pessoa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "assinaturas_consultores_modelo_fk"
            columns: ["modelo_word"]
            isOneToOne: false
            referencedRelation: "modelos_documento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "assinaturas_consultores_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: true
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      auditoria: {
        Row: {
          acao: Database["public"]["Enums"]["acao_auditoria"]
          antes: Json | null
          campos_alterados: string[] | null
          contexto: string | null
          depois: Json | null
          em: string
          id: number
          papel: string
          por: string | null
          registro_id: string
          tabela: string
          usuario_auth: string | null
        }
        ComputedFields: never
        Insert: {
          acao: Database["public"]["Enums"]["acao_auditoria"]
          antes?: Json | null
          campos_alterados?: string[] | null
          contexto?: string | null
          depois?: Json | null
          em?: string
          id?: never
          papel: string
          por?: string | null
          registro_id: string
          tabela: string
          usuario_auth?: string | null
        }
        Update: {
          acao?: Database["public"]["Enums"]["acao_auditoria"]
          antes?: Json | null
          campos_alterados?: string[] | null
          contexto?: string | null
          depois?: Json | null
          em?: string
          id?: never
          papel?: string
          por?: string | null
          registro_id?: string
          tabela?: string
          usuario_auth?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "auditoria_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      avisos: {
        Row: {
          criado_em: string
          criado_por: string | null
          dados: NonNullable<Json>
          id: string
          id_legado: string | null
          job_id: string | null
          lido_em: string | null
          moeda: Database["public"]["Enums"]["moeda"] | null
          origem: Database["public"]["Enums"]["origem_registro"]
          parte_id: string | null
          pessoa_id: string
          texto: string | null
          tipo: Database["public"]["Enums"]["tipo_aviso"]
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          dados?: NonNullable<Json>
          id?: string
          id_legado?: string | null
          job_id?: string | null
          lido_em?: string | null
          moeda?: Database["public"]["Enums"]["moeda"] | null
          origem?: Database["public"]["Enums"]["origem_registro"]
          parte_id?: string | null
          pessoa_id: string
          texto?: string | null
          tipo: Database["public"]["Enums"]["tipo_aviso"]
          valor?: number | null
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          dados?: NonNullable<Json>
          id?: string
          id_legado?: string | null
          job_id?: string | null
          lido_em?: string | null
          moeda?: Database["public"]["Enums"]["moeda"] | null
          origem?: Database["public"]["Enums"]["origem_registro"]
          parte_id?: string | null
          pessoa_id?: string
          texto?: string | null
          tipo?: Database["public"]["Enums"]["tipo_aviso"]
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "avisos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: false
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "avisos_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      baixas_sem_nota: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string
          estornado_em: string | null
          estornado_por: string | null
          id: string
          job_id: string
          motivo: string | null
          motivo_estorno: string | null
          recebimento_id: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string
          estornado_em?: string | null
          estornado_por?: string | null
          id?: string
          job_id: string
          motivo?: string | null
          motivo_estorno?: string | null
          recebimento_id?: string | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string
          estornado_em?: string | null
          estornado_por?: string | null
          id?: string
          job_id?: string
          motivo?: string | null
          motivo_estorno?: string | null
          recebimento_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "baixas_sem_nota_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixas_sem_nota_estornado_por_fkey"
            columns: ["estornado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixas_sem_nota_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixas_sem_nota_recebimento_id_fkey"
            columns: ["recebimento_id"]
            isOneToOne: true
            referencedRelation: "recebimentos"
            referencedColumns: ["id"]
          },
        ]
      }
      ci_fila: {
        Row: {
          entrou_em: string
          execucao: string
          id: number
          iniciou_em: string | null
          terminou_em: string | null
          visto_em: string
        }
        ComputedFields: never
        Insert: {
          entrou_em?: string
          execucao: string
          id?: never
          iniciou_em?: string | null
          terminou_em?: string | null
          visto_em?: string
        }
        Update: {
          entrou_em?: string
          execucao?: string
          id?: never
          iniciou_em?: string | null
          terminou_em?: string | null
          visto_em?: string
        }
        Relationships: []
      }
      cliente_dados_fiscais: {
        Row: {
          atualizado_em: string
          cliente_id: string
          criado_em: string
          documento: string | null
          endereco: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cliente_id: string
          criado_em?: string
          documento?: string | null
          endereco?: string | null
        }
        Update: {
          atualizado_em?: string
          cliente_id?: string
          criado_em?: string
          documento?: string | null
          endereco?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_dados_fiscais_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: true
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      cliente_precos: {
        Row: {
          ativo: boolean
          atualizado_em: string
          cliente_id: string
          criado_em: string
          direcao: Database["public"]["Enums"]["direcao"] | null
          id: string
          idioma_destino: string | null
          idioma_origem: string | null
          moeda: Database["public"]["Enums"]["moeda"]
          servico: Database["public"]["Enums"]["servico_preco"]
          unidade: Database["public"]["Enums"]["unidade"]
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          cliente_id: string
          criado_em?: string
          direcao?: Database["public"]["Enums"]["direcao"] | null
          id?: string
          idioma_destino?: string | null
          idioma_origem?: string | null
          moeda: Database["public"]["Enums"]["moeda"]
          servico: Database["public"]["Enums"]["servico_preco"]
          unidade: Database["public"]["Enums"]["unidade"]
          valor?: number | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          cliente_id?: string
          criado_em?: string
          direcao?: Database["public"]["Enums"]["direcao"] | null
          id?: string
          idioma_destino?: string | null
          idioma_origem?: string | null
          moeda?: Database["public"]["Enums"]["moeda"]
          servico?: Database["public"]["Enums"]["servico_preco"]
          unidade?: Database["public"]["Enums"]["unidade"]
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_precos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cliente_precos_idioma_destino_fkey"
            columns: ["idioma_destino"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "cliente_precos_idioma_origem_fkey"
            columns: ["idioma_origem"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
        ]
      }
      cliente_solicitantes: {
        Row: {
          ativo: boolean
          atualizado_em: string
          cliente_id: string
          criado_em: string
          email: string | null
          id: string
          nome: string
          telefone: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          cliente_id: string
          criado_em?: string
          email?: string | null
          id?: string
          nome: string
          telefone?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          cliente_id?: string
          criado_em?: string
          email?: string | null
          id?: string
          nome?: string
          telefone?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_solicitantes_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          atendente_id: string | null
          ativo: boolean
          atualizado_em: string
          bv_tipo: Database["public"]["Enums"]["tipo_valor"]
          bv_valor: number | null
          cliente_desde: string | null
          condicao_dias: number | null
          condicao_pagamento: string | null
          condicao_texto: string | null
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          documento_fiscal: Database["public"]["Enums"]["documento_fiscal"]
          email: string | null
          follow_up_dias: number
          follow_up_ultimo: string | null
          forma_pagamento: string | null
          id: string
          id_legado: string | null
          moeda: Database["public"]["Enums"]["moeda"]
          nome: string
          obs: string | null
          origem: Database["public"]["Enums"]["origem_registro"]
          particularidades_financeiro: string | null
          particularidades_trabalho: string | null
          pendente: boolean
          telefone: string | null
          tipo: Database["public"]["Enums"]["tipo_cliente"] | null
          urgencia_pct: number
          valor_minimo: number | null
          vencimento_base: Database["public"]["Enums"]["base_vencimento"]
        }
        ComputedFields: never
        Insert: {
          atendente_id?: string | null
          ativo?: boolean
          atualizado_em?: string
          bv_tipo?: Database["public"]["Enums"]["tipo_valor"]
          bv_valor?: number | null
          cliente_desde?: string | null
          condicao_dias?: number | null
          condicao_pagamento?: string | null
          condicao_texto?: string | null
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          documento_fiscal?: Database["public"]["Enums"]["documento_fiscal"]
          email?: string | null
          follow_up_dias?: number
          follow_up_ultimo?: string | null
          forma_pagamento?: string | null
          id?: string
          id_legado?: string | null
          moeda?: Database["public"]["Enums"]["moeda"]
          nome: string
          obs?: string | null
          origem?: Database["public"]["Enums"]["origem_registro"]
          particularidades_financeiro?: string | null
          particularidades_trabalho?: string | null
          pendente?: boolean
          telefone?: string | null
          tipo?: Database["public"]["Enums"]["tipo_cliente"] | null
          urgencia_pct?: number
          valor_minimo?: number | null
          vencimento_base?: Database["public"]["Enums"]["base_vencimento"]
        }
        Update: {
          atendente_id?: string | null
          ativo?: boolean
          atualizado_em?: string
          bv_tipo?: Database["public"]["Enums"]["tipo_valor"]
          bv_valor?: number | null
          cliente_desde?: string | null
          condicao_dias?: number | null
          condicao_pagamento?: string | null
          condicao_texto?: string | null
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          documento_fiscal?: Database["public"]["Enums"]["documento_fiscal"]
          email?: string | null
          follow_up_dias?: number
          follow_up_ultimo?: string | null
          forma_pagamento?: string | null
          id?: string
          id_legado?: string | null
          moeda?: Database["public"]["Enums"]["moeda"]
          nome?: string
          obs?: string | null
          origem?: Database["public"]["Enums"]["origem_registro"]
          particularidades_financeiro?: string | null
          particularidades_trabalho?: string | null
          pendente?: boolean
          telefone?: string | null
          tipo?: Database["public"]["Enums"]["tipo_cliente"] | null
          urgencia_pct?: number
          valor_minimo?: number | null
          vencimento_base?: Database["public"]["Enums"]["base_vencimento"]
        }
        Relationships: [
          {
            foreignKeyName: "clientes_atendente_id_fkey"
            columns: ["atendente_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clientes_condicao_pagamento_fkey"
            columns: ["condicao_pagamento"]
            isOneToOne: false
            referencedRelation: "condicoes_pagamento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "clientes_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "clientes_forma_pagamento_fkey"
            columns: ["forma_pagamento"]
            isOneToOne: false
            referencedRelation: "formas_pagamento"
            referencedColumns: ["codigo"]
          },
        ]
      }
      condicoes_pagamento: {
        Row: {
          ativo: boolean
          atualizado_em: string
          codigo: string
          criado_em: string
          dias: number | null
          fora_o_mes: boolean
          modo: Database["public"]["Enums"]["modo_cobranca"]
          nome: string
          ordem: number
          parcelas_dias: number[] | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          codigo: string
          criado_em?: string
          dias?: number | null
          fora_o_mes?: boolean
          modo: Database["public"]["Enums"]["modo_cobranca"]
          nome: string
          ordem?: number
          parcelas_dias?: number[] | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          codigo?: string
          criado_em?: string
          dias?: number | null
          fora_o_mes?: boolean
          modo?: Database["public"]["Enums"]["modo_cobranca"]
          nome?: string
          ordem?: number
          parcelas_dias?: number[] | null
        }
        Relationships: []
      }
      configuracao_empresa: {
        Row: {
          acrescimo_cartorio_pct: number
          acrescimo_cotacao_pct: number
          agencia: string | null
          atualizado_em: string
          banco: string | null
          chave_pix: string | null
          cnpj: string | null
          conta: string | null
          criado_em: string
          folga_fornecedor_du: number
          folga_prazo_cliente_du: number
          hora_padrao_fatal: string
          id: boolean
          imposto_notas_antigas_pct: number
          imposto_padrao_pct: number
          janela_desfazer_conclusao_s: number
          laudas_por_dia: number
          minutos_por_dia: number
          moeda_precos: string
          paginas_por_dia: number
          palavras_por_minuto: number
          preco_apostila: number | null
          preco_reconhecimento_firma: number | null
          razao_social: string | null
          sem_resposta_dias: number
          tipo_chave_pix: string | null
          titular_pix: string | null
        }
        ComputedFields: never
        Insert: {
          acrescimo_cartorio_pct?: number
          acrescimo_cotacao_pct?: number
          agencia?: string | null
          atualizado_em?: string
          banco?: string | null
          chave_pix?: string | null
          cnpj?: string | null
          conta?: string | null
          criado_em?: string
          folga_fornecedor_du?: number
          folga_prazo_cliente_du?: number
          hora_padrao_fatal?: string
          id?: boolean
          imposto_notas_antigas_pct?: number
          imposto_padrao_pct?: number
          janela_desfazer_conclusao_s?: number
          laudas_por_dia?: number
          minutos_por_dia?: number
          moeda_precos?: string
          paginas_por_dia?: number
          palavras_por_minuto?: number
          preco_apostila?: number | null
          preco_reconhecimento_firma?: number | null
          razao_social?: string | null
          sem_resposta_dias?: number
          tipo_chave_pix?: string | null
          titular_pix?: string | null
        }
        Update: {
          acrescimo_cartorio_pct?: number
          acrescimo_cotacao_pct?: number
          agencia?: string | null
          atualizado_em?: string
          banco?: string | null
          chave_pix?: string | null
          cnpj?: string | null
          conta?: string | null
          criado_em?: string
          folga_fornecedor_du?: number
          folga_prazo_cliente_du?: number
          hora_padrao_fatal?: string
          id?: boolean
          imposto_notas_antigas_pct?: number
          imposto_padrao_pct?: number
          janela_desfazer_conclusao_s?: number
          laudas_por_dia?: number
          minutos_por_dia?: number
          moeda_precos?: string
          paginas_por_dia?: number
          palavras_por_minuto?: number
          preco_apostila?: number | null
          preco_reconhecimento_firma?: number | null
          razao_social?: string | null
          sem_resposta_dias?: number
          tipo_chave_pix?: string | null
          titular_pix?: string | null
        }
        Relationships: []
      }
      consultores_pix: {
        Row: {
          atualizado_em: string
          chave_pix: string | null
          criado_em: string
          pessoa_id: string
          tipo_chave_pix: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          chave_pix?: string | null
          criado_em?: string
          pessoa_id: string
          tipo_chave_pix?: string | null
        }
        Update: {
          atualizado_em?: string
          chave_pix?: string | null
          criado_em?: string
          pessoa_id?: string
          tipo_chave_pix?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consultores_pix_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: true
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      contadores: {
        Row: {
          atualizado_em: string
          atualizado_por: string | null
          criado_em: string
          tipo: Database["public"]["Enums"]["tipo_contador"]
          ultimo: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          atualizado_por?: string | null
          criado_em?: string
          tipo: Database["public"]["Enums"]["tipo_contador"]
          ultimo: number
        }
        Update: {
          atualizado_em?: string
          atualizado_por?: string | null
          criado_em?: string
          tipo?: Database["public"]["Enums"]["tipo_contador"]
          ultimo?: number
        }
        Relationships: [
          {
            foreignKeyName: "contadores_atualizado_por_fkey"
            columns: ["atualizado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      custo_adiantamentos: {
        Row: {
          criado_em: string
          criado_por: string | null
          fornecedor_id: string
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          pagamento_id: string
          parte_id: string
          valor: number
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          fornecedor_id: string
          id?: string
          job_id: string
          moeda?: Database["public"]["Enums"]["moeda"]
          pagamento_id: string
          parte_id: string
          valor: number
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          fornecedor_id?: string
          id?: string
          job_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          pagamento_id?: string
          parte_id?: string
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "custo_adiantamentos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custo_adiantamentos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custo_adiantamentos_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custo_adiantamentos_pagamento"
            columns: ["pagamento_id", "fornecedor_id", "moeda"]
            isOneToOne: false
            referencedRelation: "pagamentos_fornecedores"
            referencedColumns: ["id", "fornecedor_id", "moeda"]
          },
          {
            foreignKeyName: "custo_adiantamentos_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: false
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
        ]
      }
      custos: {
        Row: {
          adiantado: number
          atualizado_em: string
          calculado_em: string | null
          criado_em: string
          criado_por: string | null
          destino_id: string | null
          fornecedor_id: string
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          pagamento_id: string | null
          parte_id: string | null
          profissional_id: string | null
          regra_id: string | null
          valor_calculado: number | null
          valor_final: number
          valor_manual: number | null
          vencimento: string | null
        }
        ComputedFields: never
        Insert: {
          adiantado?: number
          atualizado_em?: string
          calculado_em?: string | null
          criado_em?: string
          criado_por?: string | null
          destino_id?: string | null
          fornecedor_id: string
          id?: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          pagamento_id?: string | null
          parte_id?: string | null
          profissional_id?: string | null
          regra_id?: string | null
          valor_calculado?: number | null
          valor_final: number
          valor_manual?: number | null
          vencimento?: string | null
        }
        Update: {
          adiantado?: number
          atualizado_em?: string
          calculado_em?: string | null
          criado_em?: string
          criado_por?: string | null
          destino_id?: string | null
          fornecedor_id?: string
          id?: string
          job_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          pagamento_id?: string | null
          parte_id?: string | null
          profissional_id?: string | null
          regra_id?: string | null
          valor_calculado?: number | null
          valor_final?: number
          valor_manual?: number | null
          vencimento?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "custos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custos_destino_id_fkey"
            columns: ["destino_id"]
            isOneToOne: true
            referencedRelation: "orcamento_item_destinos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custos_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custos_pagamento"
            columns: ["pagamento_id", "fornecedor_id", "moeda"]
            isOneToOne: false
            referencedRelation: "pagamentos_fornecedores"
            referencedColumns: ["id", "fornecedor_id", "moeda"]
          },
          {
            foreignKeyName: "custos_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: true
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custos_profissional_id_fkey"
            columns: ["profissional_id"]
            isOneToOne: true
            referencedRelation: "orcamento_destino_profissionais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custos_regra_id_fkey"
            columns: ["regra_id"]
            isOneToOne: false
            referencedRelation: "regras_cobranca"
            referencedColumns: ["id"]
          },
        ]
      }
      documento_fiscal_jobs: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          documento_fiscal_id: string
          id: string
          imposto: number | null
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          parcela_id: string | null
          valor: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          documento_fiscal_id: string
          id?: string
          imposto?: number | null
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          parcela_id?: string | null
          valor: number
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          documento_fiscal_id?: string
          id?: string
          imposto?: number | null
          job_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          parcela_id?: string | null
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "documento_fiscal_jobs_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_fiscal_jobs_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_fiscal_jobs_nota"
            columns: ["documento_fiscal_id", "moeda"]
            isOneToOne: false
            referencedRelation: "documentos_fiscais"
            referencedColumns: ["id", "moeda"]
          },
          {
            foreignKeyName: "documento_fiscal_jobs_parcela"
            columns: ["parcela_id", "job_id"]
            isOneToOne: false
            referencedRelation: "job_parcelas"
            referencedColumns: ["id", "job_id"]
          },
        ]
      }
      documentos_fiscais: {
        Row: {
          atualizado_em: string
          cliente_id: string
          criado_em: string
          criado_por: string | null
          descricao: string | null
          emissao: string
          estornado_em: string | null
          estornado_por: string | null
          id: string
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_estorno: string | null
          numero: string
          pdf_path: string | null
          tipo: Database["public"]["Enums"]["tipo_nota"]
          valor: number
          vencimento: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cliente_id: string
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          emissao: string
          estornado_em?: string | null
          estornado_por?: string | null
          id?: string
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_estorno?: string | null
          numero: string
          pdf_path?: string | null
          tipo: Database["public"]["Enums"]["tipo_nota"]
          valor: number
          vencimento?: string | null
        }
        Update: {
          atualizado_em?: string
          cliente_id?: string
          criado_em?: string
          criado_por?: string | null
          descricao?: string | null
          emissao?: string
          estornado_em?: string | null
          estornado_por?: string | null
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          motivo_estorno?: string | null
          numero?: string
          pdf_path?: string | null
          tipo?: Database["public"]["Enums"]["tipo_nota"]
          valor?: number
          vencimento?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "documentos_fiscais_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documentos_fiscais_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documentos_fiscais_estornado_por_fkey"
            columns: ["estornado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      erros_sistema: {
        Row: {
          codigo: string | null
          criado_em: string
          id: string
          mensagem: string
          navegador: string | null
          origem: string
          pessoa_id: string
          pilha: string | null
          rota: string | null
          versao: string | null
        }
        ComputedFields: never
        Insert: {
          codigo?: string | null
          criado_em?: string
          id?: string
          mensagem: string
          navegador?: string | null
          origem: string
          pessoa_id: string
          pilha?: string | null
          rota?: string | null
          versao?: string | null
        }
        Update: {
          codigo?: string | null
          criado_em?: string
          id?: string
          mensagem?: string
          navegador?: string | null
          origem?: string
          pessoa_id?: string
          pilha?: string | null
          rota?: string | null
          versao?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "erros_sistema_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      exportacoes: {
        Row: {
          conjunto: string
          criado_em: string
          id: string
          linhas: number
          pessoa_id: string
        }
        ComputedFields: never
        Insert: {
          conjunto: string
          criado_em?: string
          id?: string
          linhas: number
          pessoa_id: string
        }
        Update: {
          conjunto?: string
          criado_em?: string
          id?: string
          linhas?: number
          pessoa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exportacoes_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      externos: {
        Row: {
          atualizado_em: string
          categorias: Database["public"]["Enums"]["categoria_externo"][]
          criado_em: string
          criado_por: string | null
          forma_pagamento: string | null
          juramentado: boolean | null
          pagamento_dias: number | null
          pagamento_modo: Database["public"]["Enums"]["pagamento_fornecedor_modo"]
          pagamento_texto: string | null
          pessoa_id: string
          variante: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          categorias: Database["public"]["Enums"]["categoria_externo"][]
          criado_em?: string
          criado_por?: string | null
          forma_pagamento?: string | null
          juramentado?: never
          pagamento_dias?: number | null
          pagamento_modo?: Database["public"]["Enums"]["pagamento_fornecedor_modo"]
          pagamento_texto?: string | null
          pessoa_id: string
          variante?: string | null
        }
        Update: {
          atualizado_em?: string
          categorias?: Database["public"]["Enums"]["categoria_externo"][]
          criado_em?: string
          criado_por?: string | null
          forma_pagamento?: string | null
          juramentado?: never
          pagamento_dias?: number | null
          pagamento_modo?: Database["public"]["Enums"]["pagamento_fornecedor_modo"]
          pagamento_texto?: string | null
          pessoa_id?: string
          variante?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "externos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "externos_forma_pagamento_fkey"
            columns: ["forma_pagamento"]
            isOneToOne: false
            referencedRelation: "formas_pagamento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "externos_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: true
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      feriados_extras: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          data: string
          id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          data: string
          id?: string
          nome: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          data?: string
          id?: string
          nome?: string
        }
        Relationships: []
      }
      formas_pagamento: {
        Row: {
          ativo: boolean
          atualizado_em: string
          codigo: string
          criado_em: string
          nome: string
          ordem: number
          uso_cliente: boolean
          uso_fornecedor: boolean
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          codigo: string
          criado_em?: string
          nome: string
          ordem?: number
          uso_cliente?: boolean
          uso_fornecedor?: boolean
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          codigo?: string
          criado_em?: string
          nome?: string
          ordem?: number
          uso_cliente?: boolean
          uso_fornecedor?: boolean
        }
        Relationships: []
      }
      funcoes: {
        Row: {
          administrativa: boolean
          ativo: boolean
          atualizado_em: string
          consultor: boolean
          criado_em: string
          nome: string
          ordem: number
          ve_indicadores_de_carga: boolean
        }
        ComputedFields: never
        Insert: {
          administrativa?: boolean
          ativo?: boolean
          atualizado_em?: string
          consultor?: boolean
          criado_em?: string
          nome: string
          ordem: number
          ve_indicadores_de_carga?: boolean
        }
        Update: {
          administrativa?: boolean
          ativo?: boolean
          atualizado_em?: string
          consultor?: boolean
          criado_em?: string
          nome?: string
          ordem?: number
          ve_indicadores_de_carga?: boolean
        }
        Relationships: []
      }
      idiomas: {
        Row: {
          alfabeto_latino: boolean | null
          ativo: boolean
          atualizado_em: string
          caso_a_caso_sem_pt: boolean
          codigo: string
          conta_palavras: boolean
          criado_em: string
          exige_tj: boolean
          mais_comum: boolean
          nome: string
          orca_interno: boolean
          ordem: number
          raro_juramentada: boolean
          raro_simples: boolean
          sigla: string | null
          tj_so_na_assinatura: boolean
          valor_fechado: boolean
        }
        ComputedFields: never
        Insert: {
          alfabeto_latino?: boolean | null
          ativo?: boolean
          atualizado_em?: string
          caso_a_caso_sem_pt?: boolean
          codigo: string
          conta_palavras?: boolean
          criado_em?: string
          exige_tj?: boolean
          mais_comum?: boolean
          nome: string
          orca_interno?: boolean
          ordem?: number
          raro_juramentada?: boolean
          raro_simples?: boolean
          sigla?: string | null
          tj_so_na_assinatura?: boolean
          valor_fechado?: boolean
        }
        Update: {
          alfabeto_latino?: boolean | null
          ativo?: boolean
          atualizado_em?: string
          caso_a_caso_sem_pt?: boolean
          codigo?: string
          conta_palavras?: boolean
          criado_em?: string
          exige_tj?: boolean
          mais_comum?: boolean
          nome?: string
          orca_interno?: boolean
          ordem?: number
          raro_juramentada?: boolean
          raro_simples?: boolean
          sigla?: string | null
          tj_so_na_assinatura?: boolean
          valor_fechado?: boolean
        }
        Relationships: []
      }
      job_etapa_partes: {
        Row: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          concluida_em?: string | null
          concluida_por?: string | null
          criado_em?: string
          criado_por?: string | null
          documentos?: number | null
          etapa_id: string
          executor_id?: string | null
          id?: string
          iniciada_em?: string | null
          numero: number
          palavras?: number | null
          palavras_contadas?: number | null
          parcial_id?: string | null
          pausada?: boolean
          prazo?: string | null
          prazo_hora?: string | null
          priorizada_em?: string | null
        }
        Update: {
          atualizado_em?: string
          concluida_em?: string | null
          concluida_por?: string | null
          criado_em?: string
          criado_por?: string | null
          documentos?: number | null
          etapa_id?: string
          executor_id?: string | null
          id?: string
          iniciada_em?: string | null
          numero?: number
          palavras?: number | null
          palavras_contadas?: number | null
          parcial_id?: string | null
          pausada?: boolean
          prazo?: string | null
          prazo_hora?: string | null
          priorizada_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_etapa_partes_concluida_por_fkey"
            columns: ["concluida_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapa_partes_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapa_partes_etapa_id_fkey"
            columns: ["etapa_id"]
            isOneToOne: false
            referencedRelation: "job_etapas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapa_partes_executor_id_fkey"
            columns: ["executor_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapa_partes_parcial_id_fkey"
            columns: ["parcial_id"]
            isOneToOne: false
            referencedRelation: "job_parciais"
            referencedColumns: ["id"]
          },
        ]
      }
      job_etapas: {
        Row: {
          atualizado_em: string
          cadeia: number
          com_erros: boolean
          correcao_de_id: string | null
          criado_em: string
          criado_por: string | null
          desfeita_em: string | null
          desfeita_por: string | null
          destino_id: string | null
          etapa_cod: string
          id: string
          item_id: string | null
          job_id: string
          ordem: number
          origem: Database["public"]["Enums"]["origem_etapa"]
          removida_em: string | null
          revisao_paralela: boolean
          revisor_finaliza: boolean
          rodada: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cadeia: number
          com_erros?: boolean
          correcao_de_id?: string | null
          criado_em?: string
          criado_por?: string | null
          desfeita_em?: string | null
          desfeita_por?: string | null
          destino_id?: string | null
          etapa_cod: string
          id?: string
          item_id?: string | null
          job_id: string
          ordem: number
          origem?: Database["public"]["Enums"]["origem_etapa"]
          removida_em?: string | null
          revisao_paralela?: boolean
          revisor_finaliza?: boolean
          rodada?: number
        }
        Update: {
          atualizado_em?: string
          cadeia?: number
          com_erros?: boolean
          correcao_de_id?: string | null
          criado_em?: string
          criado_por?: string | null
          desfeita_em?: string | null
          desfeita_por?: string | null
          destino_id?: string | null
          etapa_cod?: string
          id?: string
          item_id?: string | null
          job_id?: string
          ordem?: number
          origem?: Database["public"]["Enums"]["origem_etapa"]
          removida_em?: string | null
          revisao_paralela?: boolean
          revisor_finaliza?: boolean
          rodada?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_etapas_correcao_de_id_fkey"
            columns: ["correcao_de_id"]
            isOneToOne: false
            referencedRelation: "job_etapas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapas_desfeita_por_fkey"
            columns: ["desfeita_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapas_destino"
            columns: ["destino_id", "item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_item_destinos"
            referencedColumns: ["id", "item_id"]
          },
          {
            foreignKeyName: "job_etapas_etapa_cod_fkey"
            columns: ["etapa_cod"]
            isOneToOne: false
            referencedRelation: "tipos_etapa"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "job_etapas_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_etapas_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_mudancas: {
        Row: {
          aprovada_em: string | null
          aprovada_por: string | null
          atualizado_em: string
          copia_anterior: Json | null
          criada_em: string
          criada_por: string | null
          descartada_em: string | null
          descartada_por: string | null
          etapas_criadas: number
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_descarte: string | null
          orcamento_versao: string | null
          proposta: Json | null
          situacao: Database["public"]["Enums"]["situacao_mudanca"]
          valor_de: number
          valor_mantido_motivo: string | null
          valor_para: number
        }
        ComputedFields: never
        Insert: {
          aprovada_em?: string | null
          aprovada_por?: string | null
          atualizado_em?: string
          copia_anterior?: Json | null
          criada_em?: string
          criada_por?: string | null
          descartada_em?: string | null
          descartada_por?: string | null
          etapas_criadas?: number
          id?: string
          job_id: string
          moeda?: Database["public"]["Enums"]["moeda"]
          motivo_descarte?: string | null
          orcamento_versao?: string | null
          proposta?: Json | null
          situacao?: Database["public"]["Enums"]["situacao_mudanca"]
          valor_de: number
          valor_mantido_motivo?: string | null
          valor_para: number
        }
        Update: {
          aprovada_em?: string | null
          aprovada_por?: string | null
          atualizado_em?: string
          copia_anterior?: Json | null
          criada_em?: string
          criada_por?: string | null
          descartada_em?: string | null
          descartada_por?: string | null
          etapas_criadas?: number
          id?: string
          job_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          motivo_descarte?: string | null
          orcamento_versao?: string | null
          proposta?: Json | null
          situacao?: Database["public"]["Enums"]["situacao_mudanca"]
          valor_de?: number
          valor_mantido_motivo?: string | null
          valor_para?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_mudancas_aprovada_por_fkey"
            columns: ["aprovada_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_mudancas_criada_por_fkey"
            columns: ["criada_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_mudancas_descartada_por_fkey"
            columns: ["descartada_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_mudancas_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_parcelas: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          dias: number
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          numero: number
          substituida_em: string | null
          substituida_por: string | null
          valor: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          dias: number
          id?: string
          job_id: string
          moeda?: Database["public"]["Enums"]["moeda"]
          numero: number
          substituida_em?: string | null
          substituida_por?: string | null
          valor: number
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          dias?: number
          id?: string
          job_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          numero?: number
          substituida_em?: string | null
          substituida_por?: string | null
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_parcelas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_parcelas_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_parcelas_substituida_por_fkey"
            columns: ["substituida_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      job_parciais: {
        Row: {
          arquivo_id: string | null
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          id: string
          item_id: string | null
          job_id: string
          numero: number
          pagina_ate: number
          pagina_de: number
        }
        ComputedFields: never
        Insert: {
          arquivo_id?: string | null
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          id?: string
          item_id?: string | null
          job_id: string
          numero: number
          pagina_ate: number
          pagina_de: number
        }
        Update: {
          arquivo_id?: string | null
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          id?: string
          item_id?: string | null
          job_id?: string
          numero?: number
          pagina_ate?: number
          pagina_de?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_parciais_arquivo"
            columns: ["arquivo_id", "item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_item_arquivos"
            referencedColumns: ["id", "item_id"]
          },
          {
            foreignKeyName: "job_parciais_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_parciais_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_parciais_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_retiradas: {
        Row: {
          alvo: Database["public"]["Enums"]["alvo_retirada"]
          alvo_id: string
          classe: Database["public"]["Enums"]["classe_retirada"]
          descricao: string
          etapas_removidas: string[]
          feita_em: string
          feita_por: string | null
          id: string
          job_id: string
          motivo: string | null
          mudanca_id: string
        }
        ComputedFields: never
        Insert: {
          alvo: Database["public"]["Enums"]["alvo_retirada"]
          alvo_id: string
          classe: Database["public"]["Enums"]["classe_retirada"]
          descricao: string
          etapas_removidas?: string[]
          feita_em?: string
          feita_por?: string | null
          id?: string
          job_id: string
          motivo?: string | null
          mudanca_id: string
        }
        Update: {
          alvo?: Database["public"]["Enums"]["alvo_retirada"]
          alvo_id?: string
          classe?: Database["public"]["Enums"]["classe_retirada"]
          descricao?: string
          etapas_removidas?: string[]
          feita_em?: string
          feita_por?: string | null
          id?: string
          job_id?: string
          motivo?: string | null
          mudanca_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_retiradas_feita_por_fkey"
            columns: ["feita_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_retiradas_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_retiradas_mudanca"
            columns: ["mudanca_id", "job_id"]
            isOneToOne: false
            referencedRelation: "job_mudancas"
            referencedColumns: ["id", "job_id"]
          },
        ]
      }
      job_valores_pendentes: {
        Row: {
          criada_em: string
          criada_por: string | null
          da_equipe: boolean
          destino_id: string
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          mudanca_id: string
          resolucao:
            | Database["public"]["Enums"]["resolucao_valor_pendente"]
            | null
          resolvida_em: string | null
          resolvida_por: string | null
          valor_mantido: number
        }
        ComputedFields: never
        Insert: {
          criada_em?: string
          criada_por?: string | null
          da_equipe?: boolean
          destino_id: string
          id?: string
          job_id: string
          moeda?: Database["public"]["Enums"]["moeda"]
          mudanca_id: string
          resolucao?:
            | Database["public"]["Enums"]["resolucao_valor_pendente"]
            | null
          resolvida_em?: string | null
          resolvida_por?: string | null
          valor_mantido: number
        }
        Update: {
          criada_em?: string
          criada_por?: string | null
          da_equipe?: boolean
          destino_id?: string
          id?: string
          job_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          mudanca_id?: string
          resolucao?:
            | Database["public"]["Enums"]["resolucao_valor_pendente"]
            | null
          resolvida_em?: string | null
          resolvida_por?: string | null
          valor_mantido?: number
        }
        Relationships: [
          {
            foreignKeyName: "job_valores_pendentes_criada_por_fkey"
            columns: ["criada_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_valores_pendentes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_valores_pendentes_mudanca"
            columns: ["mudanca_id", "job_id"]
            isOneToOne: false
            referencedRelation: "job_mudancas"
            referencedColumns: ["id", "job_id"]
          },
          {
            foreignKeyName: "job_valores_pendentes_resolvida_por_fkey"
            columns: ["resolvida_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          aprovacao_desfeita_em: string | null
          aprovacao_desfeita_por: string | null
          aprovado_em: string
          aprovado_por: string | null
          arquivos_renomeados: boolean
          atualizado_em: string
          cancelado_em: string | null
          comprovante_path: string | null
          criado_em: string
          criado_por: string | null
          documento_final_recebido_em: string | null
          faturamento_mensal: boolean | null
          id: string
          id_legado: string | null
          imposto_pct: number | null
          job_original_id: string | null
          liberado_em: string | null
          liberado_por: string | null
          motivo_cancelamento: string | null
          numero: number | null
          opcao_id: string | null
          orcamento_aprovado: Json | null
          orcamento_id: string
          origem: Database["public"]["Enums"]["origem_registro"]
          pasta_transferida: boolean
          pedido_compra: string | null
          prazo: string | null
          prazo_cliente: string | null
          prazo_hora: string | null
          prazo_tipo: Database["public"]["Enums"]["prazo_tipo"] | null
          previsao_recebimento: string | null
          pronto_em: string | null
          pronto_por: string | null
          valor_revisto_em: string | null
          vencimento_base: Database["public"]["Enums"]["base_vencimento"] | null
        }
        ComputedFields: never
        Insert: {
          aprovacao_desfeita_em?: string | null
          aprovacao_desfeita_por?: string | null
          aprovado_em?: string
          aprovado_por?: string | null
          arquivos_renomeados?: boolean
          atualizado_em?: string
          cancelado_em?: string | null
          comprovante_path?: string | null
          criado_em?: string
          criado_por?: string | null
          documento_final_recebido_em?: string | null
          faturamento_mensal?: boolean | null
          id?: string
          id_legado?: string | null
          imposto_pct?: number | null
          job_original_id?: string | null
          liberado_em?: string | null
          liberado_por?: string | null
          motivo_cancelamento?: string | null
          numero?: number | null
          opcao_id?: string | null
          orcamento_aprovado?: Json | null
          orcamento_id: string
          origem?: Database["public"]["Enums"]["origem_registro"]
          pasta_transferida?: boolean
          pedido_compra?: string | null
          prazo?: string | null
          prazo_cliente?: string | null
          prazo_hora?: string | null
          prazo_tipo?: Database["public"]["Enums"]["prazo_tipo"] | null
          previsao_recebimento?: string | null
          pronto_em?: string | null
          pronto_por?: string | null
          valor_revisto_em?: string | null
          vencimento_base?:
            | Database["public"]["Enums"]["base_vencimento"]
            | null
        }
        Update: {
          aprovacao_desfeita_em?: string | null
          aprovacao_desfeita_por?: string | null
          aprovado_em?: string
          aprovado_por?: string | null
          arquivos_renomeados?: boolean
          atualizado_em?: string
          cancelado_em?: string | null
          comprovante_path?: string | null
          criado_em?: string
          criado_por?: string | null
          documento_final_recebido_em?: string | null
          faturamento_mensal?: boolean | null
          id?: string
          id_legado?: string | null
          imposto_pct?: number | null
          job_original_id?: string | null
          liberado_em?: string | null
          liberado_por?: string | null
          motivo_cancelamento?: string | null
          numero?: number | null
          opcao_id?: string | null
          orcamento_aprovado?: Json | null
          orcamento_id?: string
          origem?: Database["public"]["Enums"]["origem_registro"]
          pasta_transferida?: boolean
          pedido_compra?: string | null
          prazo?: string | null
          prazo_cliente?: string | null
          prazo_hora?: string | null
          prazo_tipo?: Database["public"]["Enums"]["prazo_tipo"] | null
          previsao_recebimento?: string | null
          pronto_em?: string | null
          pronto_por?: string | null
          valor_revisto_em?: string | null
          vencimento_base?:
            | Database["public"]["Enums"]["base_vencimento"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "jobs_aprovacao_desfeita_por_fkey"
            columns: ["aprovacao_desfeita_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_aprovado_por_fkey"
            columns: ["aprovado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_job_original_id_fkey"
            columns: ["job_original_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_liberado_por_fkey"
            columns: ["liberado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_opcao"
            columns: ["opcao_id", "orcamento_id"]
            isOneToOne: false
            referencedRelation: "orcamento_opcoes"
            referencedColumns: ["id", "orcamento_id"]
          },
          {
            foreignKeyName: "jobs_orcamento_id_fkey"
            columns: ["orcamento_id"]
            isOneToOne: false
            referencedRelation: "orcamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "jobs_pronto_por_fkey"
            columns: ["pronto_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      metas_mensais: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          mes: string
          moeda: Database["public"]["Enums"]["moeda"]
          valor: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          mes: string
          moeda?: Database["public"]["Enums"]["moeda"]
          valor: number
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          mes?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "metas_mensais_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      modelos_documento: {
        Row: {
          arquivo_path: string | null
          ativo: boolean
          atualizado_em: string
          codigo: string
          criado_em: string
          enviado_em: string | null
          enviado_por: string | null
          id: string
          nome: string
          nome_arquivo: string | null
        }
        ComputedFields: never
        Insert: {
          arquivo_path?: string | null
          ativo?: boolean
          atualizado_em?: string
          codigo: string
          criado_em?: string
          enviado_em?: string | null
          enviado_por?: string | null
          id?: string
          nome: string
          nome_arquivo?: string | null
        }
        Update: {
          arquivo_path?: string | null
          ativo?: boolean
          atualizado_em?: string
          codigo?: string
          criado_em?: string
          enviado_em?: string | null
          enviado_por?: string | null
          id?: string
          nome?: string
          nome_arquivo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "modelos_documento_enviado_por_fkey"
            columns: ["enviado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      numeros_livres: {
        Row: {
          atualizado_em: string
          criado_em: string
          id: string
          liberado_em: string
          liberado_por: string | null
          motivo: string
          numero: number
          tipo: Database["public"]["Enums"]["tipo_contador"]
          usado_em: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          id?: string
          liberado_em?: string
          liberado_por?: string | null
          motivo: string
          numero: number
          tipo: Database["public"]["Enums"]["tipo_contador"]
          usado_em?: string | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          id?: string
          liberado_em?: string
          liberado_por?: string | null
          motivo?: string
          numero?: number
          tipo?: Database["public"]["Enums"]["tipo_contador"]
          usado_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "numeros_livres_liberado_por_fkey"
            columns: ["liberado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamento_destino_profissionais: {
        Row: {
          atualizado_em: string
          criado_em: string
          destino_id: string
          id: string
          moeda: Database["public"]["Enums"]["moeda"]
          ordem: number
          pessoa_id: string | null
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          destino_id: string
          id?: string
          moeda: Database["public"]["Enums"]["moeda"]
          ordem: number
          pessoa_id?: string | null
          valor?: number | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          destino_id?: string
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          ordem?: number
          pessoa_id?: string | null
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_destino_profissionais_destino"
            columns: ["destino_id", "moeda"]
            isOneToOne: false
            referencedRelation: "orcamento_item_destinos"
            referencedColumns: ["id", "fornecedor_moeda"]
          },
          {
            foreignKeyName: "orcamento_destino_profissionais_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamento_documentos: {
        Row: {
          gerado_em: string
          gerado_por: string | null
          id: string
          modelo_codigo: string | null
          nome_arquivo: string
          numero_impresso: string
          orcamento_id: string
          path: string | null
          tipo: Database["public"]["Enums"]["tipo_documento_gerado"]
        }
        ComputedFields: never
        Insert: {
          gerado_em?: string
          gerado_por?: string | null
          id?: string
          modelo_codigo?: string | null
          nome_arquivo: string
          numero_impresso: string
          orcamento_id: string
          path?: string | null
          tipo: Database["public"]["Enums"]["tipo_documento_gerado"]
        }
        Update: {
          gerado_em?: string
          gerado_por?: string | null
          id?: string
          modelo_codigo?: string | null
          nome_arquivo?: string
          numero_impresso?: string
          orcamento_id?: string
          path?: string | null
          tipo?: Database["public"]["Enums"]["tipo_documento_gerado"]
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_documentos_gerado_por_fkey"
            columns: ["gerado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamento_documentos_modelo_codigo_fkey"
            columns: ["modelo_codigo"]
            isOneToOne: false
            referencedRelation: "modelos_documento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "orcamento_documentos_orcamento_id_fkey"
            columns: ["orcamento_id"]
            isOneToOne: false
            referencedRelation: "orcamentos"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamento_item_arquivos: {
        Row: {
          atualizado_em: string
          criado_em: string
          digitalizado: boolean | null
          duracao_seg: number | null
          id: string
          imagens: number | null
          item_id: string
          nome: string | null
          ordem: number
          paginas: number | null
          palavras: number | null
          palavras_word: number | null
          selecao_paginas: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          digitalizado?: boolean | null
          duracao_seg?: number | null
          id?: string
          imagens?: number | null
          item_id: string
          nome?: string | null
          ordem: number
          paginas?: number | null
          palavras?: number | null
          palavras_word?: number | null
          selecao_paginas?: string | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          digitalizado?: boolean | null
          duracao_seg?: number | null
          id?: string
          imagens?: number | null
          item_id?: string
          nome?: string | null
          ordem?: number
          paginas?: number | null
          palavras?: number | null
          palavras_word?: number | null
          selecao_paginas?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_item_arquivos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamento_item_destinos: {
        Row: {
          acrescimo_pct: number | null
          atualizado_em: string
          criado_em: string
          estimada: boolean
          fornecedor_id: string | null
          fornecedor_moeda: Database["public"]["Enums"]["moeda"] | null
          fornecedor_prazo_du: number | null
          fornecedor_valor: number | null
          id: string
          idioma_destino: string | null
          item_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          ordem: number
          preco_legenda_minuto: number | null
          preco_unitario: number | null
          preco_video: number | null
          sujeito_ao_minimo: boolean
          valor_cliente_manual: number | null
        }
        ComputedFields: never
        Insert: {
          acrescimo_pct?: number | null
          atualizado_em?: string
          criado_em?: string
          estimada?: boolean
          fornecedor_id?: string | null
          fornecedor_moeda?: Database["public"]["Enums"]["moeda"] | null
          fornecedor_prazo_du?: number | null
          fornecedor_valor?: number | null
          id?: string
          idioma_destino?: string | null
          item_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          ordem: number
          preco_legenda_minuto?: number | null
          preco_unitario?: number | null
          preco_video?: number | null
          sujeito_ao_minimo?: boolean
          valor_cliente_manual?: number | null
        }
        Update: {
          acrescimo_pct?: number | null
          atualizado_em?: string
          criado_em?: string
          estimada?: boolean
          fornecedor_id?: string | null
          fornecedor_moeda?: Database["public"]["Enums"]["moeda"] | null
          fornecedor_prazo_du?: number | null
          fornecedor_valor?: number | null
          id?: string
          idioma_destino?: string | null
          item_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          ordem?: number
          preco_legenda_minuto?: number | null
          preco_unitario?: number | null
          preco_video?: number | null
          sujeito_ao_minimo?: boolean
          valor_cliente_manual?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_item_destinos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamento_item_destinos_idioma_destino_fkey"
            columns: ["idioma_destino"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "orcamento_item_destinos_item"
            columns: ["item_id", "moeda"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id", "moeda"]
          },
        ]
      }
      orcamento_item_eventos: {
        Row: {
          atualizado_em: string
          criado_em: string
          data: string | null
          fim: string | null
          id: string
          inicio: string | null
          item_id: string
          ordem: number
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          data?: string | null
          fim?: string | null
          id?: string
          inicio?: string | null
          item_id: string
          ordem: number
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          data?: string | null
          fim?: string | null
          id?: string
          inicio?: string | null
          item_id?: string
          ordem?: number
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_item_eventos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamento_item_extras: {
        Row: {
          acrescimo_pct: number | null
          atualizado_em: string
          criado_em: string
          dias_uteis: number | null
          id: string
          item_id: string
          meio_envio: Database["public"]["Enums"]["meio_envio"] | null
          moeda: Database["public"]["Enums"]["moeda"]
          quantidade: number | null
          tipo: Database["public"]["Enums"]["extra_tipo"]
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          acrescimo_pct?: number | null
          atualizado_em?: string
          criado_em?: string
          dias_uteis?: number | null
          id?: string
          item_id: string
          meio_envio?: Database["public"]["Enums"]["meio_envio"] | null
          moeda: Database["public"]["Enums"]["moeda"]
          quantidade?: number | null
          tipo: Database["public"]["Enums"]["extra_tipo"]
          valor?: number | null
        }
        Update: {
          acrescimo_pct?: number | null
          atualizado_em?: string
          criado_em?: string
          dias_uteis?: number | null
          id?: string
          item_id?: string
          meio_envio?: Database["public"]["Enums"]["meio_envio"] | null
          moeda?: Database["public"]["Enums"]["moeda"]
          quantidade?: number | null
          tipo?: Database["public"]["Enums"]["extra_tipo"]
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_item_extras_item"
            columns: ["item_id", "moeda"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id", "moeda"]
          },
        ]
      }
      orcamento_item_paginas_previstas: {
        Row: {
          atualizado_em: string
          criado_em: string
          descricao: string | null
          id: string
          item_id: string
          ordem: number
          paginas: number | null
          palavras: number | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          descricao?: string | null
          id?: string
          item_id: string
          ordem: number
          paginas?: number | null
          palavras?: number | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          descricao?: string | null
          id?: string
          item_id?: string
          ordem?: number
          paginas?: number | null
          palavras?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_item_paginas_previstas_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamento_itens: {
        Row: {
          atualizado_em: string
          criado_em: string
          dupla_direta: boolean
          dupla_etapa: number | null
          dupla_grupo: string | null
          entrega: Database["public"]["Enums"]["entrega"] | null
          formatacao: Database["public"]["Enums"]["formatacao"] | null
          formatacao_conferida: boolean
          formatacao_preco_unitario: number | null
          formatacao_qtd_arquivos: number | null
          formatacao_todos_arquivos: boolean
          id: string
          idioma_origem: string | null
          imagens: number | null
          item_origem_de_id: string | null
          legenda: boolean
          legenda_antes: boolean
          legendagem: Database["public"]["Enums"]["legendagem"] | null
          mesmo_arquivo_anterior: boolean
          minimo_padrao: number | null
          minutos_legenda: number | null
          moeda: Database["public"]["Enums"]["moeda"]
          opcao_id: string
          ordem: number
          paginas: number | null
          paginas_parciais: boolean
          palavras: number | null
          preco_sugerido: number | null
          quantidade_arquivos: number | null
          quantidade_manual: number | null
          sem_taxa_arquivo: boolean
          servico: Database["public"]["Enums"]["servico"]
          unidade: Database["public"]["Enums"]["unidade"]
          unidade_video: Database["public"]["Enums"]["unidade"]
          videos_duracao_seg: number[]
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          dupla_direta?: boolean
          dupla_etapa?: number | null
          dupla_grupo?: string | null
          entrega?: Database["public"]["Enums"]["entrega"] | null
          formatacao?: Database["public"]["Enums"]["formatacao"] | null
          formatacao_conferida?: boolean
          formatacao_preco_unitario?: number | null
          formatacao_qtd_arquivos?: number | null
          formatacao_todos_arquivos?: boolean
          id?: string
          idioma_origem?: string | null
          imagens?: number | null
          item_origem_de_id?: string | null
          legenda?: boolean
          legenda_antes?: boolean
          legendagem?: Database["public"]["Enums"]["legendagem"] | null
          mesmo_arquivo_anterior?: boolean
          minimo_padrao?: number | null
          minutos_legenda?: number | null
          moeda: Database["public"]["Enums"]["moeda"]
          opcao_id: string
          ordem: number
          paginas?: number | null
          paginas_parciais?: boolean
          palavras?: number | null
          preco_sugerido?: number | null
          quantidade_arquivos?: number | null
          quantidade_manual?: number | null
          sem_taxa_arquivo?: boolean
          servico: Database["public"]["Enums"]["servico"]
          unidade?: Database["public"]["Enums"]["unidade"]
          unidade_video?: Database["public"]["Enums"]["unidade"]
          videos_duracao_seg?: number[]
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          dupla_direta?: boolean
          dupla_etapa?: number | null
          dupla_grupo?: string | null
          entrega?: Database["public"]["Enums"]["entrega"] | null
          formatacao?: Database["public"]["Enums"]["formatacao"] | null
          formatacao_conferida?: boolean
          formatacao_preco_unitario?: number | null
          formatacao_qtd_arquivos?: number | null
          formatacao_todos_arquivos?: boolean
          id?: string
          idioma_origem?: string | null
          imagens?: number | null
          item_origem_de_id?: string | null
          legenda?: boolean
          legenda_antes?: boolean
          legendagem?: Database["public"]["Enums"]["legendagem"] | null
          mesmo_arquivo_anterior?: boolean
          minimo_padrao?: number | null
          minutos_legenda?: number | null
          moeda?: Database["public"]["Enums"]["moeda"]
          opcao_id?: string
          ordem?: number
          paginas?: number | null
          paginas_parciais?: boolean
          palavras?: number | null
          preco_sugerido?: number | null
          quantidade_arquivos?: number | null
          quantidade_manual?: number | null
          sem_taxa_arquivo?: boolean
          servico?: Database["public"]["Enums"]["servico"]
          unidade?: Database["public"]["Enums"]["unidade"]
          unidade_video?: Database["public"]["Enums"]["unidade"]
          videos_duracao_seg?: number[]
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_itens_idioma_origem_fkey"
            columns: ["idioma_origem"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "orcamento_itens_item_origem_de_id_fkey"
            columns: ["item_origem_de_id"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamento_itens_opcao"
            columns: ["opcao_id", "moeda"]
            isOneToOne: false
            referencedRelation: "orcamento_opcoes"
            referencedColumns: ["id", "moeda"]
          },
        ]
      }
      orcamento_opcoes: {
        Row: {
          atualizado_em: string
          criado_em: string
          id: string
          moeda: Database["public"]["Enums"]["moeda"]
          numero: number
          orcamento_id: string
          prazo: string | null
          prazo_cliente_dias: number | null
          prazo_dias: number | null
          prazo_manual: boolean
          total_sistema: number | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          id?: string
          moeda: Database["public"]["Enums"]["moeda"]
          numero: number
          orcamento_id: string
          prazo?: string | null
          prazo_cliente_dias?: number | null
          prazo_dias?: number | null
          prazo_manual?: boolean
          total_sistema?: number | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          numero?: number
          orcamento_id?: string
          prazo?: string | null
          prazo_cliente_dias?: number | null
          prazo_dias?: number | null
          prazo_manual?: boolean
          total_sistema?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_opcoes_orcamento"
            columns: ["orcamento_id", "moeda"]
            isOneToOne: false
            referencedRelation: "orcamentos"
            referencedColumns: ["id", "moeda"]
          },
        ]
      }
      orcamento_parcelas: {
        Row: {
          atualizado_em: string
          criado_em: string
          id: string
          moeda: Database["public"]["Enums"]["moeda"]
          numero: number
          orcamento_id: string
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          numero: number
          orcamento_id: string
          valor?: number | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          numero?: number
          orcamento_id?: string
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamento_parcelas_orcamento_id_fkey"
            columns: ["orcamento_id"]
            isOneToOne: false
            referencedRelation: "orcamentos"
            referencedColumns: ["id"]
          },
        ]
      }
      orcamentos: {
        Row: {
          arquivado_em: string | null
          atualizado_em: string
          bv_tipo: Database["public"]["Enums"]["tipo_valor"]
          bv_valor: number | null
          canal: string | null
          cliente_id: string
          com_opcoes: boolean
          condicao_dias: number | null
          condicao_pagamento: string | null
          condicao_texto: string | null
          consultor_id: string | null
          coordenador_id: string | null
          criado_em: string
          criado_por: string | null
          desconto_pct: number | null
          desconto_tipo: Database["public"]["Enums"]["tipo_valor"]
          desconto_valor: number | null
          dispensa_minimo: boolean
          documento_final_em: string | null
          documento_fiscal: Database["public"]["Enums"]["documento_fiscal"]
          enviado_em: string | null
          forma_pagamento: string | null
          id: string
          id_legado: string | null
          job_original_id: string | null
          mesmo_servico_e_par: boolean | null
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_arquivamento:
            | Database["public"]["Enums"]["motivo_arquivamento"]
            | null
          numero: number | null
          numero_legado: string | null
          obs: string | null
          obs_faturamento: string | null
          opcoes_mesmos_arquivos: boolean
          origem: Database["public"]["Enums"]["origem_registro"]
          prazo: string | null
          prazo_cliente: string | null
          prazo_cliente_dias: number | null
          prazo_dias: number | null
          prazo_hora: string | null
          prazo_manual: boolean
          prazo_tipo: Database["public"]["Enums"]["prazo_tipo"] | null
          previa: boolean
          recebido_em: string
          solicitante_id: string | null
          solicitante_nome: string | null
          total_manual: number | null
          urgencia_pct: number
          urgente: boolean
          valor_minimo: number | null
          valor_por_arquivo: boolean
          valor_revisto_de: number | null
          valor_revisto_em: string | null
          valor_revisto_para: number | null
        }
        ComputedFields: never
        Insert: {
          arquivado_em?: string | null
          atualizado_em?: string
          bv_tipo?: Database["public"]["Enums"]["tipo_valor"]
          bv_valor?: number | null
          canal?: string | null
          cliente_id: string
          com_opcoes?: boolean
          condicao_dias?: number | null
          condicao_pagamento?: string | null
          condicao_texto?: string | null
          consultor_id?: string | null
          coordenador_id?: string | null
          criado_em?: string
          criado_por?: string | null
          desconto_pct?: number | null
          desconto_tipo?: Database["public"]["Enums"]["tipo_valor"]
          desconto_valor?: number | null
          dispensa_minimo?: boolean
          documento_final_em?: string | null
          documento_fiscal?: Database["public"]["Enums"]["documento_fiscal"]
          enviado_em?: string | null
          forma_pagamento?: string | null
          id?: string
          id_legado?: string | null
          job_original_id?: string | null
          mesmo_servico_e_par?: boolean | null
          moeda?: Database["public"]["Enums"]["moeda"]
          motivo_arquivamento?:
            | Database["public"]["Enums"]["motivo_arquivamento"]
            | null
          numero?: number | null
          numero_legado?: string | null
          obs?: string | null
          obs_faturamento?: string | null
          opcoes_mesmos_arquivos?: boolean
          origem?: Database["public"]["Enums"]["origem_registro"]
          prazo?: string | null
          prazo_cliente?: string | null
          prazo_cliente_dias?: number | null
          prazo_dias?: number | null
          prazo_hora?: string | null
          prazo_manual?: boolean
          prazo_tipo?: Database["public"]["Enums"]["prazo_tipo"] | null
          previa?: boolean
          recebido_em?: string
          solicitante_id?: string | null
          solicitante_nome?: string | null
          total_manual?: number | null
          urgencia_pct?: number
          urgente?: boolean
          valor_minimo?: number | null
          valor_por_arquivo?: boolean
          valor_revisto_de?: number | null
          valor_revisto_em?: string | null
          valor_revisto_para?: number | null
        }
        Update: {
          arquivado_em?: string | null
          atualizado_em?: string
          bv_tipo?: Database["public"]["Enums"]["tipo_valor"]
          bv_valor?: number | null
          canal?: string | null
          cliente_id?: string
          com_opcoes?: boolean
          condicao_dias?: number | null
          condicao_pagamento?: string | null
          condicao_texto?: string | null
          consultor_id?: string | null
          coordenador_id?: string | null
          criado_em?: string
          criado_por?: string | null
          desconto_pct?: number | null
          desconto_tipo?: Database["public"]["Enums"]["tipo_valor"]
          desconto_valor?: number | null
          dispensa_minimo?: boolean
          documento_final_em?: string | null
          documento_fiscal?: Database["public"]["Enums"]["documento_fiscal"]
          enviado_em?: string | null
          forma_pagamento?: string | null
          id?: string
          id_legado?: string | null
          job_original_id?: string | null
          mesmo_servico_e_par?: boolean | null
          moeda?: Database["public"]["Enums"]["moeda"]
          motivo_arquivamento?:
            | Database["public"]["Enums"]["motivo_arquivamento"]
            | null
          numero?: number | null
          numero_legado?: string | null
          obs?: string | null
          obs_faturamento?: string | null
          opcoes_mesmos_arquivos?: boolean
          origem?: Database["public"]["Enums"]["origem_registro"]
          prazo?: string | null
          prazo_cliente?: string | null
          prazo_cliente_dias?: number | null
          prazo_dias?: number | null
          prazo_hora?: string | null
          prazo_manual?: boolean
          prazo_tipo?: Database["public"]["Enums"]["prazo_tipo"] | null
          previa?: boolean
          recebido_em?: string
          solicitante_id?: string | null
          solicitante_nome?: string | null
          total_manual?: number | null
          urgencia_pct?: number
          urgente?: boolean
          valor_minimo?: number | null
          valor_por_arquivo?: boolean
          valor_revisto_de?: number | null
          valor_revisto_em?: string | null
          valor_revisto_para?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "orcamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamentos_condicao_pagamento_fkey"
            columns: ["condicao_pagamento"]
            isOneToOne: false
            referencedRelation: "condicoes_pagamento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "orcamentos_consultor_id_fkey"
            columns: ["consultor_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamentos_coordenador_id_fkey"
            columns: ["coordenador_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamentos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamentos_forma_pagamento_fkey"
            columns: ["forma_pagamento"]
            isOneToOne: false
            referencedRelation: "formas_pagamento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "orcamentos_job_original_id_fkey"
            columns: ["job_original_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orcamentos_solicitante_id_fkey"
            columns: ["solicitante_id"]
            isOneToOne: false
            referencedRelation: "cliente_solicitantes"
            referencedColumns: ["id"]
          },
        ]
      }
      pagamentos_fornecedores: {
        Row: {
          atualizado_em: string
          cotacao: number | null
          criado_em: string
          criado_por: string | null
          data: string
          estornado_em: string | null
          estornado_por: string | null
          forma_pagamento: string | null
          fornecedor_id: string
          id: string
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_estorno: string | null
          valor: number
          valor_brl: number | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cotacao?: number | null
          criado_em?: string
          criado_por?: string | null
          data: string
          estornado_em?: string | null
          estornado_por?: string | null
          forma_pagamento?: string | null
          fornecedor_id: string
          id?: string
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_estorno?: string | null
          valor: number
          valor_brl?: number | null
        }
        Update: {
          atualizado_em?: string
          cotacao?: number | null
          criado_em?: string
          criado_por?: string | null
          data?: string
          estornado_em?: string | null
          estornado_por?: string | null
          forma_pagamento?: string | null
          fornecedor_id?: string
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          motivo_estorno?: string | null
          valor?: number
          valor_brl?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pagamentos_fornecedores_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagamentos_fornecedores_estornado_por_fkey"
            columns: ["estornado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagamentos_fornecedores_forma_pagamento_fkey"
            columns: ["forma_pagamento"]
            isOneToOne: false
            referencedRelation: "formas_pagamento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "pagamentos_fornecedores_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      parte_aprovacoes_pagamento: {
        Row: {
          aprovada_em: string | null
          aprovada_por: string | null
          atualizado_em: string
          criado_em: string
          parte_id: string
        }
        ComputedFields: never
        Insert: {
          aprovada_em?: string | null
          aprovada_por?: string | null
          atualizado_em?: string
          criado_em?: string
          parte_id: string
        }
        Update: {
          aprovada_em?: string | null
          aprovada_por?: string | null
          atualizado_em?: string
          criado_em?: string
          parte_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parte_aprovacoes_pagamento_aprovada_por_fkey"
            columns: ["aprovada_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parte_aprovacoes_pagamento_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: true
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
        ]
      }
      parte_arquivo_palavras: {
        Row: {
          arquivo_id: string | null
          atualizado_em: string
          criado_em: string
          id: string
          palavras: number
          parte_id: string
        }
        ComputedFields: never
        Insert: {
          arquivo_id?: string | null
          atualizado_em?: string
          criado_em?: string
          id?: string
          palavras: number
          parte_id: string
        }
        Update: {
          arquivo_id?: string | null
          atualizado_em?: string
          criado_em?: string
          id?: string
          palavras?: number
          parte_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parte_arquivo_palavras_arquivo_id_fkey"
            columns: ["arquivo_id"]
            isOneToOne: false
            referencedRelation: "orcamento_item_arquivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parte_arquivo_palavras_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: false
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
        ]
      }
      parte_arquivos: {
        Row: {
          arquivo_id: string | null
          atualizado_em: string
          criado_em: string
          id: string
          parte_id: string
        }
        ComputedFields: never
        Insert: {
          arquivo_id?: string | null
          atualizado_em?: string
          criado_em?: string
          id?: string
          parte_id: string
        }
        Update: {
          arquivo_id?: string | null
          atualizado_em?: string
          criado_em?: string
          id?: string
          parte_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "parte_arquivos_arquivo_id_fkey"
            columns: ["arquivo_id"]
            isOneToOne: false
            referencedRelation: "orcamento_item_arquivos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "parte_arquivos_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: false
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
        ]
      }
      pendencias_faturamento: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          id: string
          job_id: string
          resolvida_em: string | null
          resolvida_por: string | null
          texto: string | null
          tipo: Database["public"]["Enums"]["pendencia_faturamento"]
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          id?: string
          job_id: string
          resolvida_em?: string | null
          resolvida_por?: string | null
          texto?: string | null
          tipo: Database["public"]["Enums"]["pendencia_faturamento"]
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          id?: string
          job_id?: string
          resolvida_em?: string | null
          resolvida_por?: string | null
          texto?: string | null
          tipo?: Database["public"]["Enums"]["pendencia_faturamento"]
        }
        Relationships: [
          {
            foreignKeyName: "pendencias_faturamento_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pendencias_faturamento_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pendencias_faturamento_resolvida_por_fkey"
            columns: ["resolvida_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      pessoa_capacidades: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          etapa_cod: string
          id: string
          par_raro: boolean
          pessoa_id: string
          prioridade: number
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          etapa_cod: string
          id?: string
          par_raro?: boolean
          pessoa_id: string
          prioridade?: number
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          etapa_cod?: string
          id?: string
          par_raro?: boolean
          pessoa_id?: string
          prioridade?: number
        }
        Relationships: [
          {
            foreignKeyName: "pessoa_capacidades_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pessoa_capacidades_etapa_cod_fkey"
            columns: ["etapa_cod"]
            isOneToOne: false
            referencedRelation: "tipos_etapa"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "pessoa_capacidades_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      pessoa_pares: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          id: string
          idioma_destino: string
          idioma_origem: string
          pessoa_id: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          id?: string
          idioma_destino: string
          idioma_origem: string
          pessoa_id: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          id?: string
          idioma_destino?: string
          idioma_origem?: string
          pessoa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pessoa_pares_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pessoa_pares_idioma_destino_fkey"
            columns: ["idioma_destino"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "pessoa_pares_idioma_origem_fkey"
            columns: ["idioma_origem"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "pessoa_pares_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      pessoas: {
        Row: {
          admin: boolean
          ativo: boolean
          ausente_ate: string | null
          ausente_de: string | null
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          email: string | null
          email_login: string | null
          funcao: string | null
          id: string
          id_legado: string | null
          login_desativado_em: string | null
          nome: string
          nome_assinatura: string | null
          num: string | null
          obs: string | null
          origem: Database["public"]["Enums"]["origem_registro"]
          pendente: boolean
          perfil: Database["public"]["Enums"]["perfil"] | null
          senha_redefinida_em: string | null
          senha_redefinida_por: string | null
          telefone: string | null
          tipo: Database["public"]["Enums"]["tipo_pessoa"]
          user_id: string | null
          usuario: string | null
        }
        ComputedFields: never
        Insert: {
          admin?: boolean
          ativo?: boolean
          ausente_ate?: string | null
          ausente_de?: string | null
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          email?: string | null
          email_login?: string | null
          funcao?: string | null
          id?: string
          id_legado?: string | null
          login_desativado_em?: string | null
          nome: string
          nome_assinatura?: string | null
          num?: string | null
          obs?: string | null
          origem?: Database["public"]["Enums"]["origem_registro"]
          pendente?: boolean
          perfil?: Database["public"]["Enums"]["perfil"] | null
          senha_redefinida_em?: string | null
          senha_redefinida_por?: string | null
          telefone?: string | null
          tipo?: Database["public"]["Enums"]["tipo_pessoa"]
          user_id?: string | null
          usuario?: string | null
        }
        Update: {
          admin?: boolean
          ativo?: boolean
          ausente_ate?: string | null
          ausente_de?: string | null
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          email?: string | null
          email_login?: string | null
          funcao?: string | null
          id?: string
          id_legado?: string | null
          login_desativado_em?: string | null
          nome?: string
          nome_assinatura?: string | null
          num?: string | null
          obs?: string | null
          origem?: Database["public"]["Enums"]["origem_registro"]
          pendente?: boolean
          perfil?: Database["public"]["Enums"]["perfil"] | null
          senha_redefinida_em?: string | null
          senha_redefinida_por?: string | null
          telefone?: string | null
          tipo?: Database["public"]["Enums"]["tipo_pessoa"]
          user_id?: string | null
          usuario?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pessoas_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pessoas_senha_redefinida_por_fkey"
            columns: ["senha_redefinida_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pessoas_funcao_fk"
            columns: ["funcao"]
            isOneToOne: false
            referencedRelation: "funcoes"
            referencedColumns: ["nome"]
          },
        ]
      }
      pessoas_dados_sensiveis: {
        Row: {
          atualizado_em: string
          contas: NonNullable<Json>
          criado_em: string
          criado_por: string | null
          dados_pagamento: string | null
          documento: string | null
          pessoa_id: string
          titular: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          contas?: NonNullable<Json>
          criado_em?: string
          criado_por?: string | null
          dados_pagamento?: string | null
          documento?: string | null
          pessoa_id: string
          titular?: string | null
        }
        Update: {
          atualizado_em?: string
          contas?: NonNullable<Json>
          criado_em?: string
          criado_por?: string | null
          dados_pagamento?: string | null
          documento?: string | null
          pessoa_id?: string
          titular?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pessoas_dados_sensiveis_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pessoas_dados_sensiveis_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: true
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      prazo_historico: {
        Row: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          campo?: Database["public"]["Enums"]["prazo_campo"]
          criado_em?: string
          de_data?: string | null
          de_hora?: string | null
          id?: string
          job_id: string
          motivo: string
          motivo_resposta?: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora?: string | null
          parte_id?: string | null
          respondido_em?: string | null
          respondido_por?: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em?: string
          solicitado_por?: string | null
          standby_id?: string | null
        }
        Update: {
          atualizado_em?: string
          campo?: Database["public"]["Enums"]["prazo_campo"]
          criado_em?: string
          de_data?: string | null
          de_hora?: string | null
          id?: string
          job_id?: string
          motivo?: string
          motivo_resposta?: string | null
          origem?: Database["public"]["Enums"]["prazo_origem"]
          para_data?: string
          para_hora?: string | null
          parte_id?: string | null
          respondido_em?: string | null
          respondido_por?: string | null
          situacao?: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em?: string
          solicitado_por?: string | null
          standby_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "prazo_historico_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prazo_historico_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: false
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prazo_historico_respondido_por_fkey"
            columns: ["respondido_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prazo_historico_solicitado_por_fkey"
            columns: ["solicitado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "prazo_historico_standby_id_fkey"
            columns: ["standby_id"]
            isOneToOne: false
            referencedRelation: "standby_periodos"
            referencedColumns: ["id"]
          },
        ]
      }
      precos_padrao: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          direcao: Database["public"]["Enums"]["direcao"] | null
          id: string
          idioma_destino: string | null
          idioma_origem: string
          moeda: Database["public"]["Enums"]["moeda"]
          servico: Database["public"]["Enums"]["servico_preco"]
          tipo_cliente: Database["public"]["Enums"]["tipo_cliente"]
          unidade: Database["public"]["Enums"]["unidade"]
          valor: number
          valor_minimo: number | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          direcao?: Database["public"]["Enums"]["direcao"] | null
          id?: string
          idioma_destino?: string | null
          idioma_origem: string
          moeda?: Database["public"]["Enums"]["moeda"]
          servico: Database["public"]["Enums"]["servico_preco"]
          tipo_cliente: Database["public"]["Enums"]["tipo_cliente"]
          unidade?: Database["public"]["Enums"]["unidade"]
          valor: number
          valor_minimo?: number | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          direcao?: Database["public"]["Enums"]["direcao"] | null
          id?: string
          idioma_destino?: string | null
          idioma_origem?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          servico?: Database["public"]["Enums"]["servico_preco"]
          tipo_cliente?: Database["public"]["Enums"]["tipo_cliente"]
          unidade?: Database["public"]["Enums"]["unidade"]
          valor?: number
          valor_minimo?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "precos_padrao_idioma_destino_fkey"
            columns: ["idioma_destino"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "precos_padrao_idioma_origem_fkey"
            columns: ["idioma_origem"]
            isOneToOne: false
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
        ]
      }
      recebimentos: {
        Row: {
          atualizado_em: string
          cotacao: number | null
          criado_em: string
          criado_por: string | null
          data: string
          documento_fiscal_id: string | null
          estornado_em: string | null
          estornado_por: string | null
          forma_pagamento: string
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_estorno: string | null
          valor: number
          valor_brl: number | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cotacao?: number | null
          criado_em?: string
          criado_por?: string | null
          data: string
          documento_fiscal_id?: string | null
          estornado_em?: string | null
          estornado_por?: string | null
          forma_pagamento: string
          id?: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_estorno?: string | null
          valor: number
          valor_brl?: number | null
        }
        Update: {
          atualizado_em?: string
          cotacao?: number | null
          criado_em?: string
          criado_por?: string | null
          data?: string
          documento_fiscal_id?: string | null
          estornado_em?: string | null
          estornado_por?: string | null
          forma_pagamento?: string
          id?: string
          job_id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          motivo_estorno?: string | null
          valor?: number
          valor_brl?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "recebimentos_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recebimentos_documento_fiscal_id_fkey"
            columns: ["documento_fiscal_id"]
            isOneToOne: false
            referencedRelation: "documentos_fiscais"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recebimentos_estornado_por_fkey"
            columns: ["estornado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recebimentos_forma_pagamento_fkey"
            columns: ["forma_pagamento"]
            isOneToOne: false
            referencedRelation: "formas_pagamento"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "recebimentos_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      regras_cobranca: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          direcao: Database["public"]["Enums"]["direcao"] | null
          etapa_cod: string | null
          faixas_digital: Json | null
          faixas_fisico: Json | null
          id: string
          moeda: Database["public"]["Enums"]["moeda"]
          palavras_por_lauda: number
          pessoa_id: string
          unidade: Database["public"]["Enums"]["unidade_regra"]
          valor: number | null
          vigente_ate: string | null
          vigente_desde: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          direcao?: Database["public"]["Enums"]["direcao"] | null
          etapa_cod?: string | null
          faixas_digital?: Json | null
          faixas_fisico?: Json | null
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          palavras_por_lauda?: number
          pessoa_id: string
          unidade: Database["public"]["Enums"]["unidade_regra"]
          valor?: number | null
          vigente_ate?: string | null
          vigente_desde?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          direcao?: Database["public"]["Enums"]["direcao"] | null
          etapa_cod?: string | null
          faixas_digital?: Json | null
          faixas_fisico?: Json | null
          id?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          palavras_por_lauda?: number
          pessoa_id?: string
          unidade?: Database["public"]["Enums"]["unidade_regra"]
          valor?: number | null
          vigente_ate?: string | null
          vigente_desde?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "regras_cobranca_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "regras_cobranca_etapa_cod_fkey"
            columns: ["etapa_cod"]
            isOneToOne: false
            referencedRelation: "tipos_etapa"
            referencedColumns: ["codigo"]
          },
          {
            foreignKeyName: "regras_cobranca_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      standby_periodos: {
        Row: {
          atualizado_em: string
          criado_em: string
          dias_uteis_parados: number | null
          dias_uteis_prorrogados: number
          encerrado_por: string | null
          fim: string | null
          id: string
          iniciado_por: string | null
          inicio: string
          job_id: string
          motivo: string
          prorrogacao_aplicada_em: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          dias_uteis_parados?: number | null
          dias_uteis_prorrogados?: number
          encerrado_por?: string | null
          fim?: string | null
          id?: string
          iniciado_por?: string | null
          inicio: string
          job_id: string
          motivo: string
          prorrogacao_aplicada_em?: string | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          dias_uteis_parados?: number | null
          dias_uteis_prorrogados?: number
          encerrado_por?: string | null
          fim?: string | null
          id?: string
          iniciado_por?: string | null
          inicio?: string
          job_id?: string
          motivo?: string
          prorrogacao_aplicada_em?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "standby_periodos_encerrado_por_fkey"
            columns: ["encerrado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "standby_periodos_iniciado_por_fkey"
            columns: ["iniciado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "standby_periodos_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      taxas_arquivo: {
        Row: {
          ativo: boolean
          atualizado_em: string
          criado_em: string
          idioma_codigo: string
          moeda: Database["public"]["Enums"]["moeda"]
          valor: number
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          idioma_codigo: string
          moeda?: Database["public"]["Enums"]["moeda"]
          valor: number
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          idioma_codigo?: string
          moeda?: Database["public"]["Enums"]["moeda"]
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "taxas_arquivo_idioma_codigo_fkey"
            columns: ["idioma_codigo"]
            isOneToOne: true
            referencedRelation: "idiomas"
            referencedColumns: ["codigo"]
          },
        ]
      }
      tipos_etapa: {
        Row: {
          ativo: boolean
          atualizado_em: string
          codigo: string
          conta_como_tarefa: boolean
          cor: string
          criado_em: string
          exige_palavras: boolean
          mostra_imagens: boolean
          nome: string
          ordem_padrao: number
          preparacao: boolean
          recebe_palavras: boolean
          regra_executor: Database["public"]["Enums"]["regra_executor"]
          replica_parcial: boolean
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          codigo: string
          conta_como_tarefa?: boolean
          cor: string
          criado_em?: string
          exige_palavras?: boolean
          mostra_imagens?: boolean
          nome: string
          ordem_padrao: number
          preparacao?: boolean
          recebe_palavras?: boolean
          regra_executor?: Database["public"]["Enums"]["regra_executor"]
          replica_parcial?: boolean
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          codigo?: string
          conta_como_tarefa?: boolean
          cor?: string
          criado_em?: string
          exige_palavras?: boolean
          mostra_imagens?: boolean
          nome?: string
          ordem_padrao?: number
          preparacao?: boolean
          recebe_palavras?: boolean
          regra_executor?: Database["public"]["Enums"]["regra_executor"]
          replica_parcial?: boolean
        }
        Relationships: []
      }
      tjs: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          destino_id: string | null
          folha_final: number | null
          folha_inicial: number | null
          id: string
          item_id: string | null
          juramentado_id: string | null
          livro: string | null
          numero: number
          orcamento_id: string
          ordem: number
          removido_em: string | null
          removido_por: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          destino_id?: string | null
          folha_final?: number | null
          folha_inicial?: number | null
          id?: string
          item_id?: string | null
          juramentado_id?: string | null
          livro?: string | null
          numero: number
          orcamento_id: string
          ordem: number
          removido_em?: string | null
          removido_por?: string | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          destino_id?: string | null
          folha_final?: number | null
          folha_inicial?: number | null
          id?: string
          item_id?: string | null
          juramentado_id?: string | null
          livro?: string | null
          numero?: number
          orcamento_id?: string
          ordem?: number
          removido_em?: string | null
          removido_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tjs_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tjs_destino"
            columns: ["destino_id", "item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_item_destinos"
            referencedColumns: ["id", "item_id"]
          },
          {
            foreignKeyName: "tjs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "orcamento_itens"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tjs_juramentado_id_fkey"
            columns: ["juramentado_id"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tjs_orcamento_id_fkey"
            columns: ["orcamento_id"]
            isOneToOne: false
            referencedRelation: "orcamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tjs_removido_por_fkey"
            columns: ["removido_por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
      trabalho_eventos: {
        Row: {
          criado_em: string
          em: string
          id: string
          parte_id: string
          por: string | null
          tipo: Database["public"]["Enums"]["evento_trabalho"]
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          em?: string
          id?: string
          parte_id: string
          por?: string | null
          tipo: Database["public"]["Enums"]["evento_trabalho"]
        }
        Update: {
          criado_em?: string
          em?: string
          id?: string
          parte_id?: string
          por?: string | null
          tipo?: Database["public"]["Enums"]["evento_trabalho"]
        }
        Relationships: [
          {
            foreignKeyName: "trabalho_eventos_parte_id_fkey"
            columns: ["parte_id"]
            isOneToOne: false
            referencedRelation: "job_etapa_partes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trabalho_eventos_por_fkey"
            columns: ["por"]
            isOneToOne: false
            referencedRelation: "pessoas"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acrescentar_solicitante: {
        Args: { p_cliente_id: string; p_email?: string; p_nome: string }
        Returns: string
      }
      alterar_prazo_cliente: {
        Args: {
          p_de: string
          p_job_id: string
          p_motivo: string
          p_para: string
        }
        Returns: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "prazo_historico"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      alterar_prazo_entrega: {
        Args: {
          p_de: string
          p_job_id: string
          p_motivo: string
          p_para: string
        }
        Returns: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "prazo_historico"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      anexar_pdf_nota: {
        Args: { p_nota_id: string; p_pdf_path: string }
        Returns: Json
      }
      aprovar_mudanca_do_job: {
        Args: {
          p_etapas: Json
          p_mudanca_id: string
          p_mudanca_versao: string
          p_valor_novo: number
        }
        Returns: Json
      }
      aprovar_orcamento: {
        Args: {
          p_atualizado_em_esperado?: string
          p_etapas: Json
          p_opcao_id: string
          p_orcamento_id: string
          p_prazo: Json
          p_valor: number
        }
        Returns: Json
      }
      arquivar_orcamento: {
        Args: {
          p_atualizado_em_esperado?: string
          p_motivo: string
          p_orcamento_id: string
        }
        Returns: string
      }
      arquivos_para_contar: { Args: { p_parte_id: string }; Returns: string[] }
      ativar_auditoria: {
        Args: { p_chave?: string; p_sem_valores?: boolean; p_tabela: unknown }
        Returns: undefined
      }
      avisar: {
        Args: {
          p_dados?: Json
          p_job_id?: string
          p_moeda?: Database["public"]["Enums"]["moeda"]
          p_parte_id?: string
          p_perfis?: Database["public"]["Enums"]["perfil"][]
          p_pessoas?: string[]
          p_sem_pessoa?: string
          p_texto?: string
          p_tipo: Database["public"]["Enums"]["tipo_aviso"]
          p_valor?: number
        }
        Returns: number
      }
      cancelar_job: {
        Args: {
          p_atualizado_em_esperado?: string
          p_dias_uteis_parados?: number
          p_job_id: string
          p_motivo?: string
        }
        Returns: Json
      }
      cancelar_pedido_prazo: {
        Args: { p_pedido_id: string }
        Returns: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "prazo_historico"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      chave_de_nome: { Args: { p_texto: string }; Returns: string }
      ci_fila_sair: { Args: { p_execucao: string }; Returns: undefined }
      ci_fila_vez: { Args: { p_execucao: string }; Returns: number }
      complementos_do_executor: {
        Args: { p_jobs: string[]; p_pessoa_id: string }
        Returns: Json
      }
      concluir_parte: {
        Args: {
          p_atualizado_em?: string
          p_palavras?: number
          p_palavras_arquivos?: Json
          p_parte_id: string
          p_proximas?: string[]
        }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      conferir_executor_da_parte: {
        Args: { p_parte_id: string }
        Returns: undefined
      }
      conferir_palavras_da_parte: {
        Args: {
          p_palavras: number
          p_palavras_arquivos: Json
          p_parte_id: string
        }
        Returns: number
      }
      confirmar_job_criado: {
        Args: {
          p_atualizado_em_esperado?: string
          p_job_id: string
          p_obs?: string
          p_obs_faturamento?: string
        }
        Returns: Json
      }
      corrigir_palavras_da_parte: {
        Args: {
          p_palavras: number
          p_palavras_arquivos: Json
          p_parte_id: string
        }
        Returns: undefined
      }
      confirmar_valor_do_fornecedor: {
        Args: { p_pendencia_id: string }
        Returns: Json
      }
      criar_cliente_pendente: {
        Args: {
          p_nome: string
          p_solicitante?: string
          p_tipo?: Database["public"]["Enums"]["tipo_cliente"]
        }
        Returns: Json
      }
      criar_externo_pendente: {
        Args: {
          p_categoria: Database["public"]["Enums"]["categoria_externo"]
          p_destino?: string
          p_nome: string
          p_origem?: string
        }
        Returns: Json
      }
      criar_orcamento_sem_cobranca: {
        Args: {
          p_atualizado_em?: string
          p_itens: string[]
          p_job_original_id: string
        }
        Returns: Json
      }
      criar_rodada_de_correcao: {
        Args: { p_parte_id: string; p_tipo: string }
        Returns: Json
      }
      custo_da_parte_esta_pago: {
        Args: { p_parte_id: string }
        Returns: boolean
      }
      custo_da_parte_quitado: {
        Args: { p_parte_id: string }
        Returns: boolean
      }
      custo_origem: {
        Args: {
          p_destino_id: string
          p_parte_id: string
          p_profissional_id: string
        }
        Returns: {
          fornecedor_id: string
          job_id: string
        }[]
      }
      descartar_mudanca_do_job: {
        Args: {
          p_atualizado_em: string
          p_mudanca_id: string
          p_valor_para?: number
        }
        Returns: Json
      }
      dar_baixa_sem_nota: {
        Args: {
          p_data?: string
          p_forma?: string
          p_job_id: string
          p_motivo?: string
        }
        Returns: Json
      }
      descartar_orcamento: {
        Args: { p_atualizado_em_esperado?: string; p_orcamento_id: string }
        Returns: string
      }
      definir_ausencia: {
        Args: { p_ate: string | null; p_de: string | null; p_pessoa_id: string }
        Returns: Json
      }
      desfazer_aprovacao: {
        Args: { p_atualizado_em_esperado?: string; p_job_id: string }
        Returns: Json
      }
      desfazer_conclusao: {
        Args: { p_atualizado_em?: string; p_parte_id: string }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      desfazer_correcao: {
        Args: { p_atualizado_em?: string; p_etapa_id: string }
        Returns: Json
      }
      destinos_com_etapas_dos_jobs: {
        Args: { p_job_ids: string[] }
        Returns: {
          destino_id: string
          job_id: string
        }[]
      }
      devolver_para_edt: {
        Args: { p_atualizado_em?: string; p_parte_id: string }
        Returns: Json
      }
      divisao_esperada: { Args: { p_etapa_id: string }; Returns: string[] }
      eh_consultor_do_job: { Args: { p_job_id: string }; Returns: boolean }
      eh_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      eh_coordenacao: { Args: Record<PropertyKey, never>; Returns: boolean }
      eh_executor_da_parte: { Args: { p_parte_id: string }; Returns: boolean }
      entrar_standby: {
        Args: { p_job_id: string; p_motivo: string; p_periodo_id?: string }
        Returns: {
          atualizado_em: string
          criado_em: string
          dias_uteis_parados: number | null
          dias_uteis_prorrogados: number
          encerrado_por: string | null
          fim: string | null
          id: string
          iniciado_por: string | null
          inicio: string
          job_id: string
          motivo: string
          prorrogacao_aplicada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "standby_periodos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      estornar_baixa_sem_nota: {
        Args: { p_id: string; p_motivo: string }
        Returns: Json
      }
      estornar_nota: {
        Args: { p_motivo: string; p_nota_id: string }
        Returns: Json
      }
      estornar_pagamento_fornecedor: {
        Args: { p_id: string; p_motivo: string }
        Returns: Json
      }
      estornar_recebimento: {
        Args: { p_id: string; p_motivo: string }
        Returns: Json
      }
      estrutura_do_job_para_mudanca: {
        Args: { p_job_id: string }
        Returns: Json
      }
      etapa_dividida: { Args: { p_etapa_id: string }; Returns: boolean }
      executor_principal_da_etapa: {
        Args: { p_etapa_id: string }
        Returns: string
      }
      faixas_validas: { Args: { f: Json }; Returns: boolean }
      faturamento_job: {
        Args: { p_job_id: string }
        Returns: {
          fj_antecipado: boolean
          fj_cliente_id: string
          fj_documento: string
          fj_moeda: Database["public"]["Enums"]["moeda"]
          fj_pessoa_fisica: boolean
          fj_valor: number
        }[]
      }
      fila_do_executor: { Args: { p_pessoa_id?: string }; Returns: Json }
      fin_do_revisor: { Args: { p_etapa_id: string }; Returns: string }
      financeiro_confere_nota: {
        Args: {
          p_documento_fiscal_id: string
          p_job_id: string
          p_moeda: Database["public"]["Enums"]["moeda"]
        }
        Returns: undefined
      }
      financeiro_job: {
        Args: { p_job_id: string }
        Returns: {
          job_cliente_id: string
          job_moeda: Database["public"]["Enums"]["moeda"]
        }[]
      }
      financeiro_so_estorno: {
        Args: { p_antes: Json; p_depois: Json; p_outras?: string[] }
        Returns: boolean
      }
      fonte_dos_arquivos_do_job: {
        Args: { p_job_id: string }
        Returns: {
          fonte_id: string
          item_id: string
        }[]
      }
      guardar_mudanca_do_job: {
        Args: {
          p_job_id: string
          p_mudanca_versao?: string
          p_orcamento_versao: string
          p_proposta: Json
          p_valor_para: number
        }
        Returns: Json
      }
      historico_do_executor: {
        Args: { p_mes?: string; p_pessoa_id?: string }
        Returns: Json
      }
      informar_custo: {
        Args: {
          p_destino_id?: string
          p_moeda?: Database["public"]["Enums"]["moeda"]
          p_parte_id?: string
          p_profissional_id?: string
          p_valor?: number
        }
        Returns: {
          atualizado_em: string
          calculado_em: string | null
          criado_em: string
          criado_por: string | null
          destino_id: string | null
          fornecedor_id: string
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          pagamento_id: string | null
          parte_id: string | null
          profissional_id: string | null
          regra_id: string | null
          valor_calculado: number | null
          valor_final: number
          valor_manual: number | null
          vencimento: string | null
        }
        SetofOptions: {
          from: "*"
          to: "custos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      iniciar_parte: {
        Args: {
          p_arquivo_id?: string
          p_atualizado_em?: string
          p_divisao?: Json
          p_parte_id: string
        }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      job_aguarda_documento_final: {
        Args: { p_job_id: string }
        Returns: boolean
      }
      job_cobranca: {
        Args: { p_job_id: string }
        Returns: {
          cc_dias: number
          cc_modo: Database["public"]["Enums"]["modo_cobranca"]
          cc_parcelas_dias: number[]
          cc_pessoa_fisica: boolean
          cc_valor: number
        }[]
      }
      job_cobranca_versao: { Args: { p_job_id: string }; Returns: string }
      job_cortado_para_executor: {
        Args: { p_job_id: string; p_pessoa_id: string }
        Returns: Json
      }
      job_do_executor: {
        Args: { p_job_id: string; p_pessoa_id?: string }
        Returns: Json
      }
      job_e_da_coordenadora: {
        Args: { p_job_id: string; p_pessoa_id?: string }
        Returns: boolean
      }
      job_em_standby: { Args: { p_job_id: string }; Returns: boolean }
      job_modo_cobranca: {
        Args: {
          p_faturamento_mensal: boolean
          p_modo_da_condicao: Database["public"]["Enums"]["modo_cobranca"]
        }
        Returns: Database["public"]["Enums"]["modo_cobranca"]
      }
      job_motivo_standby: { Args: { p_job_id: string }; Returns: string }
      job_para_executor: { Args: { p_job_id: string }; Returns: Json }
      job_para_prazo: {
        Args: { p_job_id: string }
        Returns: {
          aprovacao_desfeita_em: string | null
          aprovacao_desfeita_por: string | null
          aprovado_em: string
          aprovado_por: string | null
          arquivos_renomeados: boolean
          atualizado_em: string
          cancelado_em: string | null
          comprovante_path: string | null
          criado_em: string
          criado_por: string | null
          documento_final_recebido_em: string | null
          faturamento_mensal: boolean | null
          id: string
          id_legado: string | null
          imposto_pct: number | null
          job_original_id: string | null
          liberado_em: string | null
          liberado_por: string | null
          motivo_cancelamento: string | null
          numero: number | null
          opcao_id: string | null
          orcamento_aprovado: Json | null
          orcamento_id: string
          origem: Database["public"]["Enums"]["origem_registro"]
          pasta_transferida: boolean
          pedido_compra: string | null
          prazo: string | null
          prazo_cliente: string | null
          prazo_hora: string | null
          prazo_tipo: Database["public"]["Enums"]["prazo_tipo"] | null
          previsao_recebimento: string | null
          pronto_em: string | null
          pronto_por: string | null
          valor_revisto_em: string | null
          vencimento_base: Database["public"]["Enums"]["base_vencimento"] | null
        }
        SetofOptions: {
          from: "*"
          to: "jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      job_para_standby: {
        Args: { p_job_id: string }
        Returns: {
          aprovacao_desfeita_em: string | null
          aprovacao_desfeita_por: string | null
          aprovado_em: string
          aprovado_por: string | null
          arquivos_renomeados: boolean
          atualizado_em: string
          cancelado_em: string | null
          comprovante_path: string | null
          criado_em: string
          criado_por: string | null
          documento_final_recebido_em: string | null
          faturamento_mensal: boolean | null
          id: string
          id_legado: string | null
          imposto_pct: number | null
          job_original_id: string | null
          liberado_em: string | null
          liberado_por: string | null
          motivo_cancelamento: string | null
          numero: number | null
          opcao_id: string | null
          orcamento_aprovado: Json | null
          orcamento_id: string
          origem: Database["public"]["Enums"]["origem_registro"]
          pasta_transferida: boolean
          pedido_compra: string | null
          prazo: string | null
          prazo_cliente: string | null
          prazo_hora: string | null
          prazo_tipo: Database["public"]["Enums"]["prazo_tipo"] | null
          previsao_recebimento: string | null
          pronto_em: string | null
          pronto_por: string | null
          valor_revisto_em: string | null
          vencimento_base: Database["public"]["Enums"]["base_vencimento"] | null
        }
        SetofOptions: {
          from: "*"
          to: "jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      job_parcelas_congelar: { Args: { p_job_id: string }; Returns: number }
      job_parcelas_efetivas: {
        Args: { p_job_id: string }
        Returns: {
          dias: number
          numero: number
          parcela_id: string
          valor: number
        }[]
      }
      job_tem_servico_aberto: { Args: { p_job_id: string }; Returns: boolean }
      job_travar: {
        Args: { p_atualizado_em_esperado?: string; p_job_id: string }
        Returns: {
          aprovacao_desfeita_em: string | null
          aprovacao_desfeita_por: string | null
          aprovado_em: string
          aprovado_por: string | null
          arquivos_renomeados: boolean
          atualizado_em: string
          cancelado_em: string | null
          comprovante_path: string | null
          criado_em: string
          criado_por: string | null
          documento_final_recebido_em: string | null
          faturamento_mensal: boolean | null
          id: string
          id_legado: string | null
          imposto_pct: number | null
          job_original_id: string | null
          liberado_em: string | null
          liberado_por: string | null
          motivo_cancelamento: string | null
          numero: number | null
          opcao_id: string | null
          orcamento_aprovado: Json | null
          orcamento_id: string
          origem: Database["public"]["Enums"]["origem_registro"]
          pasta_transferida: boolean
          pedido_compra: string | null
          prazo: string | null
          prazo_cliente: string | null
          prazo_hora: string | null
          prazo_tipo: Database["public"]["Enums"]["prazo_tipo"] | null
          previsao_recebimento: string | null
          pronto_em: string | null
          pronto_por: string | null
          valor_revisto_em: string | null
          vencimento_base: Database["public"]["Enums"]["base_vencimento"] | null
        }
        SetofOptions: {
          from: "*"
          to: "jobs"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      liberar_job: {
        Args: { p_dias_uteis_parados?: number; p_job_id: string }
        Returns: Json
      }
      liberar_numero: {
        Args: {
          p_motivo: string
          p_numero: number
          p_tipo: Database["public"]["Enums"]["tipo_contador"]
        }
        Returns: boolean
      }
      limpar_custo_manual: {
        Args: {
          p_destino_id?: string
          p_parte_id?: string
          p_profissional_id?: string
          p_regra_id?: string
          p_valor_calculado?: number
        }
        Returns: {
          atualizado_em: string
          calculado_em: string | null
          criado_em: string
          criado_por: string | null
          destino_id: string | null
          fornecedor_id: string
          id: string
          job_id: string
          moeda: Database["public"]["Enums"]["moeda"]
          pagamento_id: string | null
          parte_id: string | null
          profissional_id: string | null
          regra_id: string | null
          valor_calculado: number | null
          valor_final: number
          valor_manual: number | null
          vencimento: string | null
        }
        SetofOptions: {
          from: "*"
          to: "custos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      login_admin_valido: { Args: { p_autor: string }; Returns: boolean }
      login_autor_valido: { Args: { p_autor: string }; Returns: boolean }
      login_avisar_senha_redefinida: {
        Args: { p_autor: string; p_pessoa: string }
        Returns: number
      }
      login_definir_admin: {
        Args: { p_admin: boolean; p_autor: string; p_pessoa: string }
        Returns: undefined
      }
      login_definir_desativado: {
        Args: { p_autor: string; p_desativado: boolean; p_pessoa: string }
        Returns: undefined
      }
      login_definir_email: {
        Args: { p_autor: string; p_email: string; p_pessoa: string }
        Returns: undefined
      }
      login_registrar_propria_senha: {
        Args: { p_pessoa: string }
        Returns: undefined
      }
      login_registrar_senha: {
        Args: { p_autor: string; p_pessoa: string }
        Returns: undefined
      }
      login_vincular: {
        Args: {
          p_autor: string
          p_perfil: Database["public"]["Enums"]["perfil"]
          p_pessoa: string
          p_user_id: string
          p_usuario: string
        }
        Returns: undefined
      }
      manter_valor_da_mudanca: {
        Args: { p_motivo: string; p_mudanca_id: string; p_mudanca_versao: string }
        Returns: Json
      }
      marcar_aprovacao_pagamento: {
        Args: { p_aprovada: boolean; p_parte_ids: string[] }
        Returns: number
      }
      marcar_avisos_lidos: { Args: { p_ids?: string[] }; Returns: number }
      marcar_disponivel_para_liberar: {
        Args: { p_job_id: string }
        Returns: Json
      }
      marcar_documento_final_recebido: {
        Args: { p_atualizado_em_esperado?: string; p_job_id: string }
        Returns: string
      }
      marcar_enviado: {
        Args: { p_atualizado_em_esperado?: string; p_orcamento_id: string }
        Returns: string
      }
      meu_historico: {
        Args: { p_mes?: string; p_pessoa_id?: string }
        Returns: Json
      }
      meus_avisos: {
        Args: { p_limite?: number; p_pessoa_id?: string }
        Returns: {
          cliente_nome: string
          criado_em: string
          criado_por: string
          criado_por_nome: string
          dados: Json
          etapa_cod: string
          id: string
          job_id: string
          job_numero: number
          lido_em: string
          moeda: Database["public"]["Enums"]["moeda"]
          orcamento_numero: number
          parte_id: string
          texto: string
          tipo: Database["public"]["Enums"]["tipo_aviso"]
          valor: number
        }[]
      }
      minhas_tarefas: { Args: { p_pessoa_id?: string }; Returns: Json }
      numeracao_tabela: {
        Args: { p_tipo: Database["public"]["Enums"]["tipo_contador"] }
        Returns: string
      }
      numero_em_uso: {
        Args: {
          p_numero: number
          p_tipo: Database["public"]["Enums"]["tipo_contador"]
        }
        Returns: boolean
      }
      numero_maximo_em_uso: {
        Args: { p_tipo: Database["public"]["Enums"]["tipo_contador"] }
        Returns: number
      }
      orcamento_copia: { Args: { p_orcamento_id: string }; Returns: Json }
      orcamento_do_destino: { Args: { p_destino_id: string }; Returns: string }
      orcamento_do_item: { Args: { p_item_id: string }; Returns: string }
      orcamento_tem_job: { Args: { p_orcamento_id: string }; Returns: boolean }
      orcamento_travar: {
        Args: { p_atualizado_em_esperado: string; p_orcamento_id: string }
        Returns: {
          arquivado_em: string | null
          atualizado_em: string
          bv_tipo: Database["public"]["Enums"]["tipo_valor"]
          bv_valor: number | null
          canal: string | null
          cliente_id: string
          com_opcoes: boolean
          condicao_dias: number | null
          condicao_pagamento: string | null
          condicao_texto: string | null
          consultor_id: string | null
          coordenador_id: string | null
          criado_em: string
          criado_por: string | null
          desconto_pct: number | null
          desconto_tipo: Database["public"]["Enums"]["tipo_valor"]
          desconto_valor: number | null
          dispensa_minimo: boolean
          documento_final_em: string | null
          documento_fiscal: Database["public"]["Enums"]["documento_fiscal"]
          enviado_em: string | null
          forma_pagamento: string | null
          id: string
          id_legado: string | null
          job_original_id: string | null
          mesmo_servico_e_par: boolean | null
          moeda: Database["public"]["Enums"]["moeda"]
          motivo_arquivamento:
            | Database["public"]["Enums"]["motivo_arquivamento"]
            | null
          numero: number | null
          numero_legado: string | null
          obs: string | null
          obs_faturamento: string | null
          opcoes_mesmos_arquivos: boolean
          origem: Database["public"]["Enums"]["origem_registro"]
          prazo: string | null
          prazo_cliente: string | null
          prazo_cliente_dias: number | null
          prazo_dias: number | null
          prazo_hora: string | null
          prazo_manual: boolean
          prazo_tipo: Database["public"]["Enums"]["prazo_tipo"] | null
          previa: boolean
          recebido_em: string
          solicitante_id: string | null
          solicitante_nome: string | null
          total_manual: number | null
          urgencia_pct: number
          urgente: boolean
          valor_minimo: number | null
          valor_por_arquivo: boolean
          valor_revisto_de: number | null
          valor_revisto_em: string | null
          valor_revisto_para: number | null
        }
        SetofOptions: {
          from: "*"
          to: "orcamentos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      parte_adiantado_em_vigor: {
        Args: { p_parte_id: string }
        Returns: number
      }
      parte_conferir_versao: {
        Args: {
          p_esperado: string
          p_parte: Omit<
            Database["public"]["Tables"]["job_etapa_partes"]["Row"],
            Database["public"]["Tables"]["job_etapa_partes"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      parte_no_aviso: { Args: { p_parte_id: string }; Returns: string }
      parte_para_trabalho: {
        Args: { p_parte_id: string }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      parte_seguinte_ja_comecou: {
        Args: { p_parte_id: string }
        Returns: string
      }
      parte_tem_adiantamento: {
        Args: { p_parte_id: string }
        Returns: boolean
      }
      parte_versao_do_pagamento: {
        Args: { p_parte_id: string }
        Returns: string
      }
      partes_externas_dos_jobs: {
        Args: { p_job_ids: string[] }
        Returns: {
          arquivo_ids: string[]
          concluida_em: string
          destino_id: string
          etapa_cod: string
          etapa_id: string
          etapa_ordem: number
          etapa_origem: Database["public"]["Enums"]["origem_etapa"]
          etapa_removida: boolean
          etapa_rodada: number
          executor_externo: boolean
          executor_id: string
          item_id: string
          job_id: string
          numero: number
          palavras: number
          palavras_contadas: number
          parcial_id: string
          parte_id: string
          partes_na_etapa: number
          partes_no_grupo_da_cotacao: number
          prazo: string
          versao: string
        }[]
      }
      partes_fin_juntas: { Args: { p_parte_id: string }; Returns: string[] }
      passar_palavras_adiante: {
        Args: { p_etapa_id: string; p_total: number }
        Returns: undefined
      }
      pausar_parte: {
        Args: { p_atualizado_em?: string; p_parte_id: string }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      pedir_correcao_ao_tradutor: {
        Args: {
          p_atualizado_em?: string
          p_parte_id: string
          p_partes_lidas?: Json
        }
        Returns: Json
      }
      perfil_atual: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["perfil"]
      }
      pessoa_atual_id: { Args: Record<PropertyKey, never>; Returns: string }
      pessoas_por_perfil: {
        Args: { p_perfis: Database["public"]["Enums"]["perfil"][] }
        Returns: string[]
      }
      prazo_conferir_cliente: {
        Args: { p_cliente: string; p_entrega: string }
        Returns: undefined
      }
      prazo_encerrar_pedido: {
        Args: { p_job_id: string; p_motivo: string }
        Returns: undefined
      }
      prazo_exigir_job_aberto: {
        Args: { p_job_id: string }
        Returns: undefined
      }
      prazo_pedir: {
        Args: {
          p_campo: Database["public"]["Enums"]["prazo_campo"]
          p_de: string
          p_job_id: string
          p_motivo: string
          p_para: string
        }
        Returns: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "prazo_historico"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      priorizar_parte: {
        Args: { p_atualizado_em?: string; p_parte_id: string }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      prorrogar_prazos: {
        Args: {
          p_cliente_de: string
          p_cliente_para: string
          p_dias: number
          p_entrega_de: string
          p_entrega_para: string
          p_job_id: string
        }
        Returns: Json
      }
      prorrogar_standby: {
        Args: {
          p_dias: number
          p_hoje: string
          p_periodo_id: string
          p_prazo_de: string
          p_prazo_para: string
        }
        Returns: {
          atualizado_em: string
          criado_em: string
          dias_uteis_parados: number | null
          dias_uteis_prorrogados: number
          encerrado_por: string | null
          fim: string | null
          id: string
          iniciado_por: string | null
          inicio: string
          job_id: string
          motivo: string
          prorrogacao_aplicada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "standby_periodos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      proximo_numero: {
        Args: { p_tipo: Database["public"]["Enums"]["tipo_contador"] }
        Returns: number
      }
      reabrir_job: { Args: { p_job_id: string }; Returns: Json }
      reabrir_orcamento: {
        Args: { p_atualizado_em_esperado?: string; p_orcamento_id: string }
        Returns: string
      }
      reabrir_parte: {
        Args: { p_atualizado_em?: string; p_parte_id: string }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      receber_documento_final: {
        Args: {
          p_atualizado_em_esperado?: string
          p_dados: Json
          p_orcamento_id: string
          p_valor_antes: number
          p_valor_novo: number
        }
        Returns: Json
      }
      registrar_adiantamento_fornecedor: {
        Args: {
          p_data: string
          p_ja_adiantado: number
          p_parte_id: string
          p_valor: number
          p_versao: string
        }
        Returns: Json
      }
      registrar_disponiveis: {
        Args: { p_itens: Json; p_job_id: string }
        Returns: number
      }
      registrar_documento_orcamento: {
        Args: {
          p_modelo: string
          p_nome_arquivo: string
          p_numero_impresso: string
          p_orcamento_id: string
          p_tipo: Database["public"]["Enums"]["tipo_documento_gerado"]
        }
        Returns: string
      }
      registrar_emissao: {
        Args: {
          p_descricao?: string
          p_emissao: string
          p_job_ids: string[]
          p_numero: string
          p_parcela_numero?: number
          p_pdf_path?: string
          p_tipo: Database["public"]["Enums"]["tipo_nota"]
          p_vencimento?: string
        }
        Returns: Json
      }
      registrar_erro: {
        Args: {
          p_codigo?: string
          p_mensagem: string
          p_navegador?: string
          p_origem: string
          p_pilha?: string
          p_rota: string
          p_versao?: string
        }
        Returns: undefined
      }
      registrar_evento: {
        Args: {
          p_parte_id: string
          p_tipo: Database["public"]["Enums"]["evento_trabalho"]
        }
        Returns: undefined
      }
      registrar_exportacao: {
        Args: { p_conjunto: string; p_linhas: number }
        Returns: undefined
      }
      registrar_pagamento_fornecedor: {
        Args: { p_custos: Json; p_data: string; p_fornecedor_id: string }
        Returns: Json
      }
      registrar_pendencia: {
        Args: {
          p_job_ids: string[]
          p_texto?: string
          p_tipo: Database["public"]["Enums"]["pendencia_faturamento"]
        }
        Returns: Json
      }
      registrar_recebimentos: {
        Args: {
          p_cotacao?: number
          p_data: string
          p_forma: string
          p_itens: Json
        }
        Returns: Json
      }
      reservar_numero_orcamento: { Args: { p_dados: Json }; Returns: Json }
      resolver_pendencia: { Args: { p_job_ids: string[] }; Returns: Json }
      responder_prazo_cliente: {
        Args: {
          p_autorizar: boolean
          p_motivo_resposta?: string
          p_pedido_id: string
        }
        Returns: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "prazo_historico"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      retirar_do_job: {
        Args: {
          p_alvos: Json
          p_cotacoes?: Json
          p_job_id: string
          p_job_versao?: string
          p_motivo: string
          p_orcamento_versao: string
          p_pedido: Json
          p_valor_para: number
        }
        Returns: Json
      }
      retomar_parte: {
        Args: { p_atualizado_em?: string; p_parte_id: string }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rotulo_da_parte: { Args: { p_parte_id: string }; Returns: string }
      sair_standby: {
        Args: {
          p_dias_uteis: number
          p_hoje: string
          p_job: Json
          p_partes?: Json
          p_periodo_id: string
        }
        Returns: {
          atualizado_em: string
          criado_em: string
          dias_uteis_parados: number | null
          dias_uteis_prorrogados: number
          encerrado_por: string | null
          fim: string | null
          id: string
          iniciado_por: string | null
          inicio: string
          job_id: string
          motivo: string
          prorrogacao_aplicada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "standby_periodos"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      salvar_alocacao: {
        Args: {
          p_divisoes?: Json
          p_etapas?: Json
          p_job_id: string
          p_partes?: Json
        }
        Returns: Json
      }
      salvar_cliente: {
        Args: { atualizado_em_esperado?: string; dados: Json }
        Returns: string
      }
      salvar_cobranca_job: {
        Args: {
          p_job_id: string
          p_parcelas: Json
          p_vencimento_base: Database["public"]["Enums"]["base_vencimento"]
          p_versao_esperada: string
        }
        Returns: Json
      }
      salvar_conclusoes: {
        Args: { p_acoes: Json; p_job_id: string }
        Returns: Json
      }
      salvar_financeiro_job: {
        Args: {
          p_atualizado_em_esperado?: string
          p_comprovante_path: string
          p_faturamento_mensal: boolean
          p_job_id: string
          p_obs_faturamento: string
          p_pedido_compra: string
          p_previsao_recebimento: string
        }
        Returns: Json
      }
      salvar_imposto_padrao: {
        Args: { p_pct: number; p_pct_anterior: number }
        Returns: Json
      }
      salvar_janela_desfazer_conclusao: {
        Args: { p_anterior: number; p_segundos: number }
        Returns: number
      }
      salvar_orcamento: {
        Args: { atualizado_em_esperado?: string; dados: Json }
        Returns: Json
      }
      salvar_orcamento_e_parcelas: {
        Args: { atualizado_em_esperado?: string; dados: Json }
        Returns: Json
      }
      salvar_padrao_cartorio: {
        Args: { p_apostila?: number; p_reconhecimento_firma?: number }
        Returns: boolean
      }
      salvar_pessoa_externa: {
        Args: {
          p_dados_sensiveis?: Json
          p_externo: Json
          p_pares?: Json
          p_pessoa: Json
          p_prioridades?: Json
          p_regras?: Json
        }
        Returns: string
      }
      salvar_pessoa_interna: {
        Args: { p_capacidades?: Json; p_pessoa: Json }
        Returns: string
      }
      salvar_tj: {
        Args: { p_blocos: Json; p_job_id: string }
        Returns: undefined
      }
      segundos_para_desfazer_conclusao: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      solicitar_prazo_cliente: {
        Args: {
          p_de: string
          p_job_id: string
          p_motivo: string
          p_para: string
        }
        Returns: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "prazo_historico"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      solicitar_prazo_entrega: {
        Args: {
          p_de: string
          p_job_id: string
          p_motivo: string
          p_para: string
        }
        Returns: {
          atualizado_em: string
          campo: Database["public"]["Enums"]["prazo_campo"]
          criado_em: string
          de_data: string | null
          de_hora: string | null
          id: string
          job_id: string
          motivo: string
          motivo_resposta: string | null
          origem: Database["public"]["Enums"]["prazo_origem"]
          para_data: string
          para_hora: string | null
          parte_id: string | null
          respondido_em: string | null
          respondido_por: string | null
          situacao: Database["public"]["Enums"]["prazo_situacao"]
          solicitado_em: string
          solicitado_por: string | null
          standby_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "prazo_historico"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      suporte_definir_admin: {
        Args: { p_admin: boolean; p_pessoa: string }
        Returns: undefined
      }
      tem_perfil: {
        Args: { perfis: Database["public"]["Enums"]["perfil"][] }
        Returns: boolean
      }
      texto_da_parte: { Args: { p_parte_id: string }; Returns: string }
      tirar_prioridade: {
        Args: { p_atualizado_em?: string; p_parte_id: string }
        Returns: {
          atualizado_em: string
          concluida_em: string | null
          concluida_por: string | null
          criado_em: string
          criado_por: string | null
          documentos: number | null
          etapa_id: string
          executor_id: string | null
          id: string
          iniciada_em: string | null
          numero: number
          palavras: number | null
          palavras_contadas: number | null
          parcial_id: string | null
          pausada: boolean
          prazo: string | null
          prazo_hora: string | null
          priorizada_em: string | null
        }
        SetofOptions: {
          from: "*"
          to: "job_etapa_partes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      trabalho_complementos: { Args: { p_jobs: string[] }; Returns: Json }
    }
    Enums: {
      acao_auditoria: "insert" | "update" | "delete"
      alvo_retirada: "arquivo" | "destino" | "item"
      base_vencimento: "entrega" | "nota"
      categoria_externo: "simples" | "juramentada" | "interpretacao"
      classe_retirada: "livre" | "comecada"
      direcao: "traducao" | "versao"
      documento_fiscal: "nf" | "invoice" | "sem"
      entrega: "digital" | "fisico"
      evento_trabalho: "iniciar" | "pausar" | "retomar" | "concluir" | "reabrir"
      extra_tipo:
        | "cdt"
        | "apostila"
        | "reconhecimento_firma"
        | "etiqueta"
        | "taxa_servico"
        | "envio"
      formatacao:
        | "nao_aplicavel"
        | "diagramacao"
        | "imagens_diagramadas"
        | "imagens_texto_corrido"
        | "texto_corrido"
        | "editoracao"
      legendagem: "srt" | "queimada"
      meio_envio: "correios" | "motoboy"
      modo_cobranca: "antecipado" | "nota" | "mensal"
      moeda: "BRL" | "USD" | "EUR" | "CAD"
      motivo_arquivamento: "recusado" | "sem_resposta" | "descartado"
      origem_etapa: "gerada" | "manual" | "correcao" | "rodada"
      origem_registro: "sistema" | "prototipo" | "planilha"
      pagamento_fornecedor_modo:
        | "aprovacao"
        | "dias"
        | "mes20"
        | "outro"
        | "antecipado"
        | "combinado"
      pendencia_faturamento: "pc" | "dados" | "aprov" | "outro"
      perfil: "coordenacao" | "comercial" | "financeiro" | "executor"
      prazo_campo: "entrega" | "cliente"
      prazo_origem: "manual" | "standby" | "pedido"
      prazo_situacao: "pendente" | "autorizado" | "recusado" | "aplicado"
      prazo_tipo: "ideal" | "fatal" | "data"
      regra_executor: "capacidade" | "qualquer_executor" | "juramentado_do_par"
      resolucao_valor_pendente: "confirmado" | "atualizado" | "saiu"
      servico:
        | "simples"
        | "juramentada"
        | "certificada"
        | "revisao"
        | "video"
        | "transcricao"
        | "interpretacao"
        | "apostilamento"
      servico_preco:
        | "simples"
        | "juramentada"
        | "revisao"
        | "diagramacao_pagina"
        | "imagem"
      situacao_mudanca: "aguardando" | "aprovada" | "descartada"
      tipo_aviso:
        | "disp"
        | "prio"
        | "pausa"
        | "pronto"
        | "faturar"
        | "aprovado"
        | "prazo_pedido"
        | "prazo_resposta"
        | "concluido"
        | "nota"
        | "job_cancelado"
        | "job_valor_mudou"
        | "servico_retirado"
        | "conclusao_desfeita"
        | "senha_redefinida"
        | "email_login_alterado"
        | "custo_informado"
        | "cobranca_mudou"
      tipo_cliente: "pf" | "pj" | "agencia" | "estrangeira"
      tipo_contador: "orcamento" | "job"
      tipo_documento_gerado: "docx" | "pdf"
      tipo_nota: "nf" | "invoice"
      tipo_pessoa: "INT" | "EXT"
      tipo_valor: "pct" | "valor"
      unidade:
        | "palavra"
        | "lauda"
        | "pagina"
        | "documento"
        | "imagem"
        | "minuto"
        | "hora"
      unidade_regra: "lauda" | "palavra" | "pagina" | "fixo" | "manual"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      acao_auditoria: ["insert", "update", "delete"],
      alvo_retirada: ["arquivo", "destino", "item"],
      base_vencimento: ["entrega", "nota"],
      categoria_externo: ["simples", "juramentada", "interpretacao"],
      classe_retirada: ["livre", "comecada"],
      direcao: ["traducao", "versao"],
      documento_fiscal: ["nf", "invoice", "sem"],
      entrega: ["digital", "fisico"],
      evento_trabalho: ["iniciar", "pausar", "retomar", "concluir", "reabrir"],
      extra_tipo: [
        "cdt",
        "apostila",
        "reconhecimento_firma",
        "etiqueta",
        "taxa_servico",
        "envio",
      ],
      formatacao: [
        "nao_aplicavel",
        "diagramacao",
        "imagens_diagramadas",
        "imagens_texto_corrido",
        "texto_corrido",
        "editoracao",
      ],
      legendagem: ["srt", "queimada"],
      meio_envio: ["correios", "motoboy"],
      modo_cobranca: ["antecipado", "nota", "mensal"],
      moeda: ["BRL", "USD", "EUR", "CAD"],
      motivo_arquivamento: ["recusado", "sem_resposta", "descartado"],
      origem_etapa: ["gerada", "manual", "correcao", "rodada"],
      origem_registro: ["sistema", "prototipo", "planilha"],
      pagamento_fornecedor_modo: [
        "aprovacao",
        "dias",
        "mes20",
        "outro",
        "antecipado",
        "combinado",
      ],
      pendencia_faturamento: ["pc", "dados", "aprov", "outro"],
      perfil: ["coordenacao", "comercial", "financeiro", "executor"],
      prazo_campo: ["entrega", "cliente"],
      prazo_origem: ["manual", "standby", "pedido"],
      prazo_situacao: ["pendente", "autorizado", "recusado", "aplicado"],
      prazo_tipo: ["ideal", "fatal", "data"],
      regra_executor: ["capacidade", "qualquer_executor", "juramentado_do_par"],
      resolucao_valor_pendente: ["confirmado", "atualizado", "saiu"],
      servico: [
        "simples",
        "juramentada",
        "certificada",
        "revisao",
        "video",
        "transcricao",
        "interpretacao",
        "apostilamento",
      ],
      servico_preco: [
        "simples",
        "juramentada",
        "revisao",
        "diagramacao_pagina",
        "imagem",
      ],
      situacao_mudanca: ["aguardando", "aprovada", "descartada"],
      tipo_aviso: [
        "disp",
        "prio",
        "pausa",
        "pronto",
        "faturar",
        "aprovado",
        "prazo_pedido",
        "prazo_resposta",
        "concluido",
        "nota",
        "job_cancelado",
        "job_valor_mudou",
        "servico_retirado",
        "conclusao_desfeita",
        "senha_redefinida",
        "email_login_alterado",
        "custo_informado",
        "cobranca_mudou",
      ],
      tipo_cliente: ["pf", "pj", "agencia", "estrangeira"],
      tipo_contador: ["orcamento", "job"],
      tipo_documento_gerado: ["docx", "pdf"],
      tipo_nota: ["nf", "invoice"],
      tipo_pessoa: ["INT", "EXT"],
      tipo_valor: ["pct", "valor"],
      unidade: [
        "palavra",
        "lauda",
        "pagina",
        "documento",
        "imagem",
        "minuto",
        "hora",
      ],
      unidade_regra: ["lauda", "palavra", "pagina", "fixo", "manual"],
    },
  },
} as const
