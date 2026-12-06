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
          modelo_word: string
          pessoa_id: string
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cargo?: string | null
          criado_em?: string
          modelo_word?: string
          pessoa_id: string
        }
        Update: {
          atualizado_em?: string
          cargo?: string | null
          criado_em?: string
          modelo_word?: string
          pessoa_id?: string
        }
        Relationships: [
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
      cliente_dados_fiscais: {
        Row: {
          atualizado_em: string
          cliente_id: string
          criado_em: string
          documento: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          cliente_id: string
          criado_em?: string
          documento?: string | null
        }
        Update: {
          atualizado_em?: string
          cliente_id?: string
          criado_em?: string
          documento?: string | null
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
          tipo: Database["public"]["Enums"]["tipo_cliente"]
          urgencia_pct: number
          valor_minimo: number | null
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
          tipo?: Database["public"]["Enums"]["tipo_cliente"]
          urgencia_pct?: number
          valor_minimo?: number | null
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
          tipo?: Database["public"]["Enums"]["tipo_cliente"]
          urgencia_pct?: number
          valor_minimo?: number | null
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
        }
        Relationships: []
      }
      configuracao_empresa: {
        Row: {
          atualizado_em: string
          chave_pix: string | null
          cnpj: string | null
          criado_em: string
          id: boolean
          imposto_padrao_pct: number | null
          moeda_precos: string
          preco_apostila: number | null
          preco_reconhecimento_firma: number | null
          razao_social: string | null
          tipo_chave_pix: string | null
          titular_pix: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          chave_pix?: string | null
          cnpj?: string | null
          criado_em?: string
          id?: boolean
          imposto_padrao_pct?: number | null
          moeda_precos?: string
          preco_apostila?: number | null
          preco_reconhecimento_firma?: number | null
          razao_social?: string | null
          tipo_chave_pix?: string | null
          titular_pix?: string | null
        }
        Update: {
          atualizado_em?: string
          chave_pix?: string | null
          cnpj?: string | null
          criado_em?: string
          id?: boolean
          imposto_padrao_pct?: number | null
          moeda_precos?: string
          preco_apostila?: number | null
          preco_reconhecimento_firma?: number | null
          razao_social?: string | null
          tipo_chave_pix?: string | null
          titular_pix?: string | null
        }
        Relationships: []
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
        }
        Update: {
          administrativa?: boolean
          ativo?: boolean
          atualizado_em?: string
          consultor?: boolean
          criado_em?: string
          nome?: string
          ordem?: number
        }
        Relationships: []
      }
      idiomas: {
        Row: {
          alfabeto_latino: boolean | null
          ativo: boolean
          atualizado_em: string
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
        }
        ComputedFields: never
        Insert: {
          alfabeto_latino?: boolean | null
          ativo?: boolean
          atualizado_em?: string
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
        }
        Update: {
          alfabeto_latino?: boolean | null
          ativo?: boolean
          atualizado_em?: string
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
        }
        Relationships: []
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
          ativo: boolean
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          desativado_em: string | null
          email: string | null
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
          telefone: string | null
          tipo: Database["public"]["Enums"]["tipo_pessoa"]
          user_id: string | null
          usuario: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          email?: string | null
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
          telefone?: string | null
          tipo?: Database["public"]["Enums"]["tipo_pessoa"]
          user_id?: string | null
          usuario?: string | null
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          desativado_em?: string | null
          email?: string | null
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
          cor: string
          criado_em: string
          exige_palavras: boolean
          nome: string
          ordem_padrao: number
          regra_executor: Database["public"]["Enums"]["regra_executor"]
          replica_parcial: boolean
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string
          codigo: string
          cor: string
          criado_em?: string
          exige_palavras?: boolean
          nome: string
          ordem_padrao: number
          regra_executor?: Database["public"]["Enums"]["regra_executor"]
          replica_parcial?: boolean
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string
          codigo?: string
          cor?: string
          criado_em?: string
          exige_palavras?: boolean
          nome?: string
          ordem_padrao?: number
          regra_executor?: Database["public"]["Enums"]["regra_executor"]
          replica_parcial?: boolean
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ativar_auditoria: {
        Args: { p_chave?: string; p_sem_valores?: boolean; p_tabela: unknown }
        Returns: undefined
      }
      eh_coordenacao: { Args: Record<PropertyKey, never>; Returns: boolean }
      faixas_validas: { Args: { f: Json }; Returns: boolean }
      login_autor_valido: { Args: { p_autor: string }; Returns: boolean }
      login_definir_desativado: {
        Args: { p_autor: string; p_desativado: boolean; p_pessoa: string }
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
      perfil_atual: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["perfil"]
      }
      pessoa_atual_id: { Args: Record<PropertyKey, never>; Returns: string }
      salvar_cliente: {
        Args: { atualizado_em_esperado?: string; dados: Json }
        Returns: string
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
      tem_perfil: {
        Args: { perfis: Database["public"]["Enums"]["perfil"][] }
        Returns: boolean
      }
    }
    Enums: {
      acao_auditoria: "insert" | "update" | "delete"
      categoria_externo: "simples" | "juramentada" | "interpretacao"
      direcao: "traducao" | "versao"
      documento_fiscal: "nf" | "invoice" | "sem"
      modo_cobranca: "antecipado" | "nota" | "mensal"
      moeda: "BRL" | "USD"
      origem_registro: "sistema" | "prototipo" | "planilha"
      pagamento_fornecedor_modo:
        | "aprovacao"
        | "dias"
        | "mes20"
        | "outro"
        | "antecipado"
        | "combinado"
      perfil: "coordenacao" | "comercial" | "financeiro" | "executor"
      regra_executor: "capacidade" | "qualquer_executor" | "juramentado_do_par"
      servico_preco:
        | "simples"
        | "juramentada"
        | "revisao"
        | "diagramacao_pagina"
        | "imagem"
      tipo_cliente: "pf" | "pj" | "agencia" | "estrangeira"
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
      categoria_externo: ["simples", "juramentada", "interpretacao"],
      direcao: ["traducao", "versao"],
      documento_fiscal: ["nf", "invoice", "sem"],
      modo_cobranca: ["antecipado", "nota", "mensal"],
      moeda: ["BRL", "USD"],
      origem_registro: ["sistema", "prototipo", "planilha"],
      pagamento_fornecedor_modo: [
        "aprovacao",
        "dias",
        "mes20",
        "outro",
        "antecipado",
        "combinado",
      ],
      perfil: ["coordenacao", "comercial", "financeiro", "executor"],
      regra_executor: ["capacidade", "qualquer_executor", "juramentado_do_par"],
      servico_preco: [
        "simples",
        "juramentada",
        "revisao",
        "diagramacao_pagina",
        "imagem",
      ],
      tipo_cliente: ["pf", "pj", "agencia", "estrangeira"],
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
