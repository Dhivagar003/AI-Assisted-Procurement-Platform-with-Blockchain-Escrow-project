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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      activity: {
        Row: {
          action: string
          created_at: string
          detail: string
          id: string
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          detail?: string
          id?: string
          user_id?: string
        }
        Update: {
          action?: string
          created_at?: string
          detail?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_decisions: {
        Row: {
          actor: string
          at_iso: string
          audit_id: string
          created_at: string
          decision: string
          detail: string
          feature: string
          hash: string
          id: string
          input_hash: string
          output_hash: string
          prev_hash: string
          seq: number
          summary: string
        }
        Insert: {
          actor: string
          at_iso: string
          audit_id: string
          created_at?: string
          decision: string
          detail?: string
          feature: string
          hash: string
          id?: string
          input_hash: string
          output_hash: string
          prev_hash: string
          seq: number
          summary?: string
        }
        Update: {
          actor?: string
          at_iso?: string
          audit_id?: string
          created_at?: string
          decision?: string
          detail?: string
          feature?: string
          hash?: string
          id?: string
          input_hash?: string
          output_hash?: string
          prev_hash?: string
          seq?: number
          summary?: string
        }
        Relationships: []
      }
      ai_requests: {
        Row: {
          at: string
          feature: string
          id: string
          ok: boolean
          provider: string
          user_id: string
        }
        Insert: {
          at?: string
          feature: string
          id?: string
          ok?: boolean
          provider?: string
          user_id: string
        }
        Update: {
          at?: string
          feature?: string
          id?: string
          ok?: boolean
          provider?: string
          user_id?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          at_iso: string
          created_at: string
          detail: string
          hash: string
          id: string
          prev_hash: string
          seq: number
          who_id: string
        }
        Insert: {
          action: string
          at_iso: string
          created_at?: string
          detail?: string
          hash: string
          id?: string
          prev_hash: string
          seq: number
          who_id: string
        }
        Update: {
          action?: string
          at_iso?: string
          created_at?: string
          detail?: string
          hash?: string
          id?: string
          prev_hash?: string
          seq?: number
          who_id?: string
        }
        Relationships: []
      }
      delivery_jobs: {
        Row: {
          agreed_fee: number | null
          assigned_at: string | null
          code: string
          completed_at: string | null
          created_at: string
          delivery_ok: boolean
          drop_address: string
          drop_lat: number | null
          drop_lng: number | null
          drop_photo: string
          fee: number
          history: Json
          id: string
          invoice_id: string
          items: string[]
          manager_id: string
          partner_feedback: string | null
          partner_id: string | null
          partner_rating: number | null
          paused: string | null
          paused_at: string | null
          pickup_address: string
          pickup_lat: number | null
          pickup_lng: number | null
          pickup_ok: boolean
          pickup_photo: string
          request_id: string
          required_by: string
          size: string
          stage: number
          status: string
          vendor_id: string
          weight_kg: number
        }
        Insert: {
          agreed_fee?: number | null
          assigned_at?: string | null
          code: string
          completed_at?: string | null
          created_at?: string
          delivery_ok?: boolean
          drop_address: string
          drop_lat?: number | null
          drop_lng?: number | null
          drop_photo?: string
          fee?: number
          history?: Json
          id?: string
          invoice_id: string
          items?: string[]
          manager_id: string
          partner_feedback?: string | null
          partner_id?: string | null
          partner_rating?: number | null
          paused?: string | null
          paused_at?: string | null
          pickup_address: string
          pickup_lat?: number | null
          pickup_lng?: number | null
          pickup_ok?: boolean
          pickup_photo?: string
          request_id: string
          required_by?: string
          size?: string
          stage?: number
          status?: string
          vendor_id: string
          weight_kg?: number
        }
        Update: {
          agreed_fee?: number | null
          assigned_at?: string | null
          code?: string
          completed_at?: string | null
          created_at?: string
          delivery_ok?: boolean
          drop_address?: string
          drop_lat?: number | null
          drop_lng?: number | null
          drop_photo?: string
          fee?: number
          history?: Json
          id?: string
          invoice_id?: string
          items?: string[]
          manager_id?: string
          partner_feedback?: string | null
          partner_id?: string | null
          partner_rating?: number | null
          paused?: string | null
          paused_at?: string | null
          pickup_address?: string
          pickup_lat?: number | null
          pickup_lng?: number | null
          pickup_ok?: boolean
          pickup_photo?: string
          request_id?: string
          required_by?: string
          size?: string
          stage?: number
          status?: string
          vendor_id?: string
          weight_kg?: number
        }
        Relationships: [
          {
            foreignKeyName: "delivery_jobs_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_evidence: {
        Row: {
          created_at: string
          id: string
          invoice_id: string
          note: string
          path: string
          uploaded_by: string
        }
        Insert: {
          created_at?: string
          id?: string
          invoice_id: string
          note?: string
          path: string
          uploaded_by: string
        }
        Update: {
          created_at?: string
          id?: string
          invoice_id?: string
          note?: string
          path?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_evidence_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      escrow: {
        Row: {
          amount: number
          amount_paise: number
          disputed_at: string | null
          funding: string
          invoice_id: string
          locked_at: string | null
          manager_id: string
          payment_id: string | null
          reason: string | null
          state: string
          updated_at: string
          vendor_id: string
        }
        Insert: {
          amount?: number
          amount_paise?: number
          disputed_at?: string | null
          funding?: string
          invoice_id: string
          locked_at?: string | null
          manager_id: string
          payment_id?: string | null
          reason?: string | null
          state?: string
          updated_at?: string
          vendor_id: string
        }
        Update: {
          amount?: number
          amount_paise?: number
          disputed_at?: string | null
          funding?: string
          invoice_id?: string
          locked_at?: string | null
          manager_id?: string
          payment_id?: string | null
          reason?: string | null
          state?: string
          updated_at?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "escrow_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: true
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory: {
        Row: {
          brands: string[]
          category: string
          id: string
          in_stock: boolean
          item: string
          quantity: number
          unit_price: number
          updated_at: string
          vendor_id: string
        }
        Insert: {
          brands?: string[]
          category: string
          id?: string
          in_stock?: boolean
          item: string
          quantity?: number
          unit_price?: number
          updated_at?: string
          vendor_id?: string
        }
        Update: {
          brands?: string[]
          category?: string
          id?: string
          in_stock?: boolean
          item?: string
          quantity?: number
          unit_price?: number
          updated_at?: string
          vendor_id?: string
        }
        Relationships: []
      }
      invoices: {
        Row: {
          approved_at: string | null
          created_at: string
          currency: string
          delivery_charge: number
          delivery_estimate: string
          delivery_partner: string
          gst_percent: number
          id: string
          item: string
          lines: Json
          manager_id: string
          note: string
          payment_method: string | null
          payment_status: string
          price_commitment: string | null
          price_salt: string | null
          quantity: number
          rating: number | null
          request_id: string
          status: string
          unit_price: number
          vendor_id: string
        }
        Insert: {
          approved_at?: string | null
          created_at?: string
          currency?: string
          delivery_charge?: number
          delivery_estimate?: string
          delivery_partner?: string
          gst_percent?: number
          id?: string
          item?: string
          lines?: Json
          manager_id: string
          note?: string
          payment_method?: string | null
          payment_status?: string
          price_commitment?: string | null
          price_salt?: string | null
          quantity?: number
          rating?: number | null
          request_id: string
          status?: string
          unit_price?: number
          vendor_id: string
        }
        Update: {
          approved_at?: string | null
          created_at?: string
          currency?: string
          delivery_charge?: number
          delivery_estimate?: string
          delivery_partner?: string
          gst_percent?: number
          id?: string
          item?: string
          lines?: Json
          manager_id?: string
          note?: string
          payment_method?: string | null
          payment_status?: string
          price_commitment?: string | null
          price_salt?: string | null
          quantity?: number
          rating?: number | null
          request_id?: string
          status?: string
          unit_price?: number
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      job_codes: {
        Row: {
          attempts: number
          code: string
          job_id: string
          kind: string
          locked_until: string | null
        }
        Insert: {
          attempts?: number
          code: string
          job_id: string
          kind: string
          locked_until?: string | null
        }
        Update: {
          attempts?: number
          code?: string
          job_id?: string
          kind?: string
          locked_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_codes_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "delivery_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      job_offers: {
        Row: {
          counter_fee: number | null
          distance_km: number | null
          id: string
          job_id: string
          note: string | null
          partner_id: string
          responded_at: string | null
          sent_at: string
          status: string
        }
        Insert: {
          counter_fee?: number | null
          distance_km?: number | null
          id?: string
          job_id: string
          note?: string | null
          partner_id: string
          responded_at?: string | null
          sent_at?: string
          status?: string
        }
        Update: {
          counter_fee?: number | null
          distance_km?: number | null
          id?: string
          job_id?: string
          note?: string | null
          partner_id?: string
          responded_at?: string | null
          sent_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "job_offers_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "delivery_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      ledger_blocks: {
        Row: {
          at_iso: string
          commitment: string | null
          created_at: string
          detail_hash: string | null
          hash: string
          kind: string
          label: string
          number: number
          parties: string[]
          prev_hash: string
          ref_id: string
          tx_hash: string
        }
        Insert: {
          at_iso: string
          commitment?: string | null
          created_at?: string
          detail_hash?: string | null
          hash: string
          kind: string
          label?: string
          number: number
          parties?: string[]
          prev_hash: string
          ref_id: string
          tx_hash: string
        }
        Update: {
          at_iso?: string
          commitment?: string | null
          created_at?: string
          detail_hash?: string | null
          hash?: string
          kind?: string
          label?: string
          number?: number
          parties?: string[]
          prev_hash?: string
          ref_id?: string
          tx_hash?: string
        }
        Relationships: []
      }
      login_events: {
        Row: {
          at: string
          email_hash: string
          id: string
          ip_hash: string | null
          locked: boolean
          ok: boolean
          user_agent: string
          user_id: string | null
        }
        Insert: {
          at?: string
          email_hash: string
          id?: string
          ip_hash?: string | null
          locked?: boolean
          ok: boolean
          user_agent?: string
          user_id?: string | null
        }
        Update: {
          at?: string
          email_hash?: string
          id?: string
          ip_hash?: string | null
          locked?: boolean
          ok?: boolean
          user_agent?: string
          user_id?: string | null
        }
        Relationships: []
      }
      login_guard: {
        Row: {
          email_hash: string
          fails: number
          locked_until: string | null
          updated_at: string
        }
        Insert: {
          email_hash: string
          fails?: number
          locked_until?: string | null
          updated_at?: string
        }
        Update: {
          email_hash?: string
          fails?: number
          locked_until?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          body: string
          created_at: string
          id: string
          read: boolean
          recipient_id: string
          sender_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          read?: boolean
          recipient_id: string
          sender_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          read?: boolean
          recipient_id?: string
          sender_id?: string
        }
        Relationships: []
      }
      mfa_backup_codes: {
        Row: {
          code_hash: string
          created_at: string
          id: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          code_hash: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          code_hash?: string
          created_at?: string
          id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          id: string
          link: Json | null
          read: boolean
          title: string
          type: string
          user_id: string
        }
        Insert: {
          body?: string
          created_at?: string
          id?: string
          link?: Json | null
          read?: boolean
          title: string
          type: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          link?: Json | null
          read?: boolean
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      payments: {
        Row: {
          amount_paise: number
          created_at: string
          created_by: string
          failure_reason: string | null
          gateway_signature: string | null
          gateway_token: string | null
          gateway_txn_id: string | null
          id: string
          invoice_id: string
          manager_id: string
          merchant_txn_id: string
          paid_out_at: string | null
          payout_reference: string | null
          payout_status: string | null
          provider: string
          refund_reason: string | null
          refund_reference: string | null
          refund_status: string | null
          refund_txn_id: string | null
          refunded_at: string | null
          status: string
          updated_at: string
          upi_reference: string | null
          vendor_id: string
        }
        Insert: {
          amount_paise: number
          created_at?: string
          created_by: string
          failure_reason?: string | null
          gateway_signature?: string | null
          gateway_token?: string | null
          gateway_txn_id?: string | null
          id?: string
          invoice_id: string
          manager_id: string
          merchant_txn_id: string
          paid_out_at?: string | null
          payout_reference?: string | null
          payout_status?: string | null
          provider: string
          refund_reason?: string | null
          refund_reference?: string | null
          refund_status?: string | null
          refund_txn_id?: string | null
          refunded_at?: string | null
          status?: string
          updated_at?: string
          upi_reference?: string | null
          vendor_id: string
        }
        Update: {
          amount_paise?: number
          created_at?: string
          created_by?: string
          failure_reason?: string | null
          gateway_signature?: string | null
          gateway_token?: string | null
          gateway_txn_id?: string | null
          id?: string
          invoice_id?: string
          manager_id?: string
          merchant_txn_id?: string
          paid_out_at?: string | null
          payout_reference?: string | null
          payout_status?: string | null
          provider?: string
          refund_reason?: string | null
          refund_reference?: string | null
          refund_status?: string | null
          refund_txn_id?: string | null
          refunded_at?: string | null
          status?: string
          updated_at?: string
          upi_reference?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          address: string
          banner: string
          business_details: string
          business_name: string
          business_type: string | null
          created_at: string
          display_name: string
          gstin: string
          id: string
          latitude: number | null
          live_at: string | null
          logo: string
          longitude: number | null
          online: boolean
          partner_approved: boolean
          phone: string
          photo: string
          supply_categories: string[]
          updated_at: string
          username: string
          vehicle: string
        }
        Insert: {
          address?: string
          banner?: string
          business_details?: string
          business_name?: string
          business_type?: string | null
          created_at?: string
          display_name?: string
          gstin?: string
          id: string
          latitude?: number | null
          live_at?: string | null
          logo?: string
          longitude?: number | null
          online?: boolean
          partner_approved?: boolean
          phone?: string
          photo?: string
          supply_categories?: string[]
          updated_at?: string
          username: string
          vehicle?: string
        }
        Update: {
          address?: string
          banner?: string
          business_details?: string
          business_name?: string
          business_type?: string | null
          created_at?: string
          display_name?: string
          gstin?: string
          id?: string
          latitude?: number | null
          live_at?: string | null
          logo?: string
          longitude?: number | null
          online?: boolean
          partner_approved?: boolean
          phone?: string
          photo?: string
          supply_categories?: string[]
          updated_at?: string
          username?: string
          vehicle?: string
        }
        Relationships: []
      }
      requests: {
        Row: {
          business_type: string | null
          category: string
          company_name: string
          contact_name: string
          country: string
          created_at: string
          delivery_address: string
          id: string
          items: Json
          language: string
          latitude: number | null
          longitude: number | null
          manager_id: string
          notes: string
          phone: string
          quantity: number
          required_by: string | null
          sealed: Json | null
          selected_vendor_id: string | null
          status: string
          title: string
          urgency: string
        }
        Insert: {
          business_type?: string | null
          category?: string
          company_name?: string
          contact_name?: string
          country?: string
          created_at?: string
          delivery_address?: string
          id?: string
          items?: Json
          language?: string
          latitude?: number | null
          longitude?: number | null
          manager_id: string
          notes?: string
          phone?: string
          quantity?: number
          required_by?: string | null
          sealed?: Json | null
          selected_vendor_id?: string | null
          status?: string
          title: string
          urgency?: string
        }
        Update: {
          business_type?: string | null
          category?: string
          company_name?: string
          contact_name?: string
          country?: string
          created_at?: string
          delivery_address?: string
          id?: string
          items?: Json
          language?: string
          latitude?: number | null
          longitude?: number | null
          manager_id?: string
          notes?: string
          phone?: string
          quantity?: number
          required_by?: string | null
          sealed?: Json | null
          selected_vendor_id?: string | null
          status?: string
          title?: string
          urgency?: string
        }
        Relationships: []
      }
      sealed_quotes: {
        Row: {
          commitment: string
          committed_at: string
          id: string
          request_id: string
          revealed: Json | null
          vendor_id: string
        }
        Insert: {
          commitment: string
          committed_at?: string
          id?: string
          request_id: string
          revealed?: Json | null
          vendor_id: string
        }
        Update: {
          commitment?: string
          committed_at?: string
          id?: string
          request_id?: string
          revealed?: Json | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sealed_quotes_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
      support_replies: {
        Row: {
          author_id: string
          body: string
          created_at: string
          from_staff: boolean
          id: string
          ticket_id: string
        }
        Insert: {
          author_id: string
          body: string
          created_at?: string
          from_staff?: boolean
          id?: string
          ticket_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          from_staff?: boolean
          id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_replies_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_ticket_notes: {
        Row: {
          assigned_to: string | null
          internal_note: string
          ticket_id: string
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          assigned_to?: string | null
          internal_note?: string
          ticket_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          assigned_to?: string | null
          internal_note?: string
          ticket_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_notes_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: true
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          body: string
          created_at: string
          id: string
          kind: string
          status: string
          subject: string
          updated_at: string
          user_id: string
        }
        Insert: {
          body: string
          created_at?: string
          id?: string
          kind: string
          status?: string
          subject: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          kind?: string
          status?: string
          subject?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      team_invites: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          created_at: string
          email: string
          id: string
          invited_by: string
          owner_id: string
          status: string
          team_role: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email: string
          id?: string
          invited_by: string
          owner_id: string
          status?: string
          team_role: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          created_at?: string
          email?: string
          id?: string
          invited_by?: string
          owner_id?: string
          status?: string
          team_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_invites_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      team_members: {
        Row: {
          invited_by: string | null
          joined_at: string
          member_id: string
          owner_id: string
          team_role: string
        }
        Insert: {
          invited_by?: string | null
          joined_at?: string
          member_id: string
          owner_id: string
          team_role: string
        }
        Update: {
          invited_by?: string | null
          joined_at?: string
          member_id?: string
          owner_id?: string
          team_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_members_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_members_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_kv: {
        Row: {
          key: string
          updated_at: string
          user_id: string
          value: Json | null
        }
        Insert: {
          key: string
          updated_at?: string
          user_id: string
          value?: Json | null
        }
        Update: {
          key?: string
          updated_at?: string
          user_id?: string
          value?: Json | null
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      vendor_documents: {
        Row: {
          file_name: string
          id: string
          kind: string
          mime: string
          owner_id: string
          path: string
          size_bytes: number | null
          uploaded_at: string
        }
        Insert: {
          file_name?: string
          id?: string
          kind: string
          mime?: string
          owner_id?: string
          path: string
          size_bytes?: number | null
          uploaded_at?: string
        }
        Update: {
          file_name?: string
          id?: string
          kind?: string
          mime?: string
          owner_id?: string
          path?: string
          size_bytes?: number | null
          uploaded_at?: string
        }
        Relationships: []
      }
      vendor_responses: {
        Row: {
          alternatives: Json | null
          brands: string[] | null
          created_at: string
          delivery_eta: string | null
          free_delivery_above: number | null
          id: string
          message: string | null
          note: string | null
          price_range: string | null
          reasons: string[] | null
          reject_reason: string | null
          request_id: string
          status: string
          vendor_id: string
        }
        Insert: {
          alternatives?: Json | null
          brands?: string[] | null
          created_at?: string
          delivery_eta?: string | null
          free_delivery_above?: number | null
          id?: string
          message?: string | null
          note?: string | null
          price_range?: string | null
          reasons?: string[] | null
          reject_reason?: string | null
          request_id: string
          status: string
          vendor_id: string
        }
        Update: {
          alternatives?: Json | null
          brands?: string[] | null
          created_at?: string
          delivery_eta?: string | null
          free_delivery_above?: number | null
          id?: string
          message?: string | null
          note?: string | null
          price_range?: string | null
          reasons?: string[] | null
          reject_reason?: string | null
          request_id?: string
          status?: string
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_responses_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "requests"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _lock_escrow: {
        Args: {
          p_amount: number
          p_gateway_txn: string
          p_payment: string
          p_signature: string
        }
        Returns: string
      }
      add_dispute_evidence: {
        Args: { p_invoice: string; p_note?: string; p_path: string }
        Returns: string
      }
      admin_mark_payout: {
        Args: { p_payment: string; p_reference: string }
        Returns: undefined
      }
      admin_mark_refund_sent: {
        Args: { p_payment: string; p_reference: string }
        Returns: undefined
      }
      admin_payment_queue: { Args: never; Returns: Json }
      admin_retry_refund: { Args: { p_payment: string }; Returns: undefined }
      admin_verify_upi_payment: {
        Args: { p_approve: boolean; p_note?: string; p_payment: string }
        Returns: string
      }
      advance_job: { Args: { p_job: string }; Returns: undefined }
      assign_job: {
        Args: { p_job: string; p_partner: string }
        Returns: undefined
      }
      attach_pending_invite: {
        Args: { _email: string; _uid: string }
        Returns: undefined
      }
      audit_sign_in: {
        Args: { p_locked: boolean; p_ok: boolean; p_who: string }
        Returns: undefined
      }
      broadcast_request: { Args: { p: Json }; Returns: string }
      can_see_job: { Args: { _job: string }; Returns: boolean }
      check_partner_documents: { Args: never; Returns: Json }
      choose_business: {
        Args: { p_categories?: string[]; p_items?: Json; p_slug: string }
        Returns: undefined
      }
      claim_refund: { Args: { p_payment: string }; Returns: boolean }
      commit_sealed_quote: {
        Args: { p_commitment: string; p_request: string }
        Returns: undefined
      }
      confirm_job_code: {
        Args: { p_code: string; p_job: string; p_kind: string }
        Returns: string
      }
      create_backup_codes: { Args: { p_hashes: string[] }; Returns: number }
      create_delivery_job: { Args: { p: Json }; Returns: string }
      decide_invoice: {
        Args: { p_action: string; p_invoice: string; p_payment_method?: string }
        Returns: undefined
      }
      directory: {
        Args: never
        Returns: {
          address: string
          business_name: string
          business_type: string
          created_at: string
          display_name: string
          gstin: string
          id: string
          latitude: number
          live_at: string
          logo: string
          longitude: number
          online: boolean
          partner_approved: boolean
          partner_rating: number
          phone: string
          photo: string
          role: Database["public"]["Enums"]["app_role"]
          supply_categories: string[]
          username: string
          vehicle: string
          vendor_rating: number
        }[]
      }
      dispute_escrow: {
        Args: { p_invoice: string; p_reason: string }
        Returns: undefined
      }
      four_digit_code: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      help_link_for: { Args: { _uid: string }; Returns: Json }
      invite_team_member: {
        Args: { p_email: string; p_role: string }
        Returns: string
      }
      invoice_total: {
        Args: { i: Database["public"]["Tables"]["invoices"]["Row"] }
        Returns: number
      }
      invoice_total_paise: {
        Args: { i: Database["public"]["Tables"]["invoices"]["Row"] }
        Returns: number
      }
      iso: { Args: { t: string }; Returns: string }
      issue_invoice: { Args: { p: Json }; Returns: string }
      jtext_array: { Args: { j: Json }; Returns: string[] }
      km_between: {
        Args: { lat1: number; lat2: number; lng1: number; lng2: number }
        Returns: number
      }
      ledger_append: {
        Args: {
          p_commitment?: string
          p_detail_hash?: string
          p_kind: string
          p_label: string
          p_parties: string[]
          p_ref: string
        }
        Returns: Json
      }
      lock_escrow_payment: {
        Args: {
          p_amount_paise?: number
          p_gateway_signature: string
          p_gateway_txn_id?: string
          p_invoice_id: string
          p_payment_id: string
        }
        Returns: string
      }
      log_activity: {
        Args: { _action: string; _detail: string; _uid: string }
        Returns: undefined
      }
      mark_notifications_read: {
        Args: { p_all?: boolean; p_id?: string; p_type?: string }
        Returns: undefined
      }
      mark_thread_read: { Args: { p_partner: string }; Returns: undefined }
      my_business_type: { Args: never; Returns: string }
      my_team: { Args: never; Returns: Json }
      name_of: { Args: { _id: string }; Returns: string }
      notify_user: {
        Args: {
          _body: string
          _link: Json
          _title: string
          _type: string
          _uid: string
        }
        Returns: undefined
      }
      paise: { Args: { rupees: number }; Returns: number }
      rate_partner: {
        Args: { p_feedback?: string; p_job: string; p_rating: number }
        Returns: undefined
      }
      rate_vendor: {
        Args: { p_invoice: string; p_rating: number }
        Returns: undefined
      }
      record_ai_decision: {
        Args: {
          p_decision: string
          p_detail: string
          p_feature: string
          p_input_hash: string
          p_output_hash: string
          p_summary: string
        }
        Returns: Json
      }
      record_payment_failure: {
        Args: { p_gateway_txn?: string; p_payment: string; p_reason: string }
        Returns: undefined
      }
      record_refund: {
        Args: {
          p_payment: string
          p_reference?: string
          p_status: string
          p_txn?: string
        }
        Returns: undefined
      }
      release_escrow: { Args: { p_invoice: string }; Returns: undefined }
      remove_team_member: { Args: { p_member: string }; Returns: undefined }
      reply_support_ticket: {
        Args: { p_body: string; p_ticket: string }
        Returns: string
      }
      report_job_issue: {
        Args: { p_job: string; p_note: string; p_resume?: boolean }
        Returns: undefined
      }
      request_recipient_count: { Args: { p_request: string }; Returns: number }
      require_aal2: { Args: never; Returns: undefined }
      require_team: { Args: { _action: string }; Returns: undefined }
      respond_to_job: {
        Args: {
          p_action: string
          p_counter_fee?: number
          p_job: string
          p_note?: string
        }
        Returns: undefined
      }
      respond_to_request: { Args: { p: Json }; Returns: undefined }
      reveal_sealed_quote: {
        Args: {
          p_amount: number
          p_price_range: string
          p_request: string
          p_salt: string
        }
        Returns: string
      }
      revoke_team_invite: { Args: { p_invite: string }; Returns: undefined }
      role_of: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      save_profile: { Args: { p: Json }; Returns: undefined }
      select_vendor: {
        Args: { p_request: string; p_vendor: string }
        Returns: undefined
      }
      send_job_offers: {
        Args: { p_job: string; p_partners: string[] }
        Returns: undefined
      }
      send_message: {
        Args: { p_body: string; p_recipient: string }
        Returns: undefined
      }
      set_job_photo: {
        Args: { p_job: string; p_kind: string; p_photo: string }
        Returns: undefined
      }
      set_payment_token: {
        Args: { p_payment: string; p_token: string }
        Returns: undefined
      }
      set_team_role: {
        Args: { p_member: string; p_role: string }
        Returns: undefined
      }
      settle_due_disputes: { Args: never; Returns: number }
      sha256_hex: { Args: { s: string }; Returns: string }
      start_invoice_payment: {
        Args: { p_invoice: string; p_provider: string }
        Returns: Json
      }
      storage_invoice_party: { Args: { p_invoice: string }; Returns: boolean }
      storage_job_access: {
        Args: { p_job: string; p_write: boolean }
        Returns: boolean
      }
      submit_partner_onboarding: { Args: never; Returns: boolean }
      submit_upi_reference: {
        Args: { p_payment: string; p_reference: string }
        Returns: undefined
      }
      support_inbox: { Args: never; Returns: Json }
      team_can: { Args: { _action: string; _uid: string }; Returns: boolean }
      team_overview: { Args: never; Returns: Json }
      team_role_of: { Args: { _uid: string }; Returns: string }
      tenant_of: { Args: { _uid: string }; Returns: string }
      unopened_invited_user: { Args: { _email: string }; Returns: string }
      update_partner_status: { Args: { p: Json }; Returns: undefined }
      update_support_ticket: {
        Args: {
          p_assign_to_me?: boolean
          p_note?: string
          p_status?: string
          p_ticket: string
        }
        Returns: undefined
      }
      user_id_for_email: { Args: { p_email: string }; Returns: string }
      username_available: { Args: { p_username: string }; Returns: boolean }
      verify_audit_chain: { Args: never; Returns: number }
      write_audit: {
        Args: { _action: string; _at?: string; _detail: string; _who: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "manager" | "vendor" | "delivery" | "auditor" | "admin"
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
  public: {
    Enums: {
      app_role: ["manager", "vendor", "delivery", "auditor", "admin"],
    },
  },
} as const
