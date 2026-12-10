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
  public: {
    Tables: {
      affected_areas: {
        Row: {
          created_at: string
          disaster_id: string
          id: string
          is_simulated: boolean
          lat: number
          lng: number
          name: string
          population: number
          radius_km: number
          risk_level: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          disaster_id: string
          id?: string
          is_simulated?: boolean
          lat: number
          lng: number
          name: string
          population?: number
          radius_km?: number
          risk_level?: string
        }
        Update: {
          created_at?: string
          disaster_id?: string
          id?: string
          is_simulated?: boolean
          lat?: number
          lng?: number
          name?: string
          population?: number
          radius_km?: number
          risk_level?: string
        }
        Relationships: [
          {
            foreignKeyName: "affected_areas_disaster_id_fkey"
            columns: ["disaster_id"]
            isOneToOne: false
            referencedRelation: "disasters"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_executions: {
        Row: {
          agent_key: string
          attempts: number
          error: string | null
          finished_at: string | null
          id: string
          llm_used: boolean
          output: NonNullable<Json>
          run_id: string
          started_at: string
          status: string
          step: number
          summary: string
        }
        ComputedFields: never
        Insert: {
          agent_key: string
          attempts?: number
          error?: string | null
          finished_at?: string | null
          id?: string
          llm_used?: boolean
          output?: NonNullable<Json>
          run_id: string
          started_at?: string
          status?: string
          step: number
          summary?: string
        }
        Update: {
          agent_key?: string
          attempts?: number
          error?: string | null
          finished_at?: string | null
          id?: string
          llm_used?: boolean
          output?: NonNullable<Json>
          run_id?: string
          started_at?: string
          status?: string
          step?: number
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_executions_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "workflow_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      agent_messages: {
        Row: {
          content: string
          created_at: string
          from_agent: string
          id: string
          run_id: string
          to_agent: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          from_agent: string
          id?: string
          run_id: string
          to_agent: string
        }
        Update: {
          content?: string
          created_at?: string
          from_agent?: string
          id?: string
          run_id?: string
          to_agent?: string
        }
        Relationships: [
          {
            foreignKeyName: "agent_messages_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "workflow_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      approvals: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          justification: string
          order_id: string
          requested_at: string
          requested_by: string | null
          requested_by_agent: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          justification?: string
          order_id: string
          requested_at?: string
          requested_by?: string | null
          requested_by_agent?: string | null
          status?: string
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          justification?: string
          order_id?: string
          requested_at?: string
          requested_by?: string | null
          requested_by_agent?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "approvals_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "relief_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_label: string | null
          created_at: string
          details: NonNullable<Json>
          entity_id: string | null
          entity_type: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string | null
          id?: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_label?: string | null
          created_at?: string
          details?: NonNullable<Json>
          entity_id?: string | null
          entity_type?: string | null
          id?: string
        }
        Relationships: []
      }
      deliveries: {
        Row: {
          delay_minutes: number
          delay_reason: string | null
          delivered_at: string | null
          evidence_reference: string | null
          id: string
          is_simulated: boolean
          order_id: string
          progress_base: number
          progress_started_at: string | null
          received_quantity: number | null
          recipient_id: string | null
          route_id: string | null
          sim_duration_s: number
          started_at: string
          status: string
          vehicle_id: string
          delivery_progress: number | null
        }
        ComputedFields: "delivery_progress"
        Insert: {
          delay_minutes?: number
          delay_reason?: string | null
          delivered_at?: string | null
          evidence_reference?: string | null
          id?: string
          is_simulated?: boolean
          order_id: string
          progress_base?: number
          progress_started_at?: string | null
          received_quantity?: number | null
          recipient_id?: string | null
          route_id?: string | null
          sim_duration_s?: number
          started_at?: string
          status?: string
          vehicle_id: string
        }
        Update: {
          delay_minutes?: number
          delay_reason?: string | null
          delivered_at?: string | null
          evidence_reference?: string | null
          id?: string
          is_simulated?: boolean
          order_id?: string
          progress_base?: number
          progress_started_at?: string | null
          received_quantity?: number | null
          recipient_id?: string | null
          route_id?: string | null
          sim_duration_s?: number
          started_at?: string
          status?: string
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "deliveries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "relief_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deliveries_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "routes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "deliveries_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_incidents: {
        Row: {
          created_at: string
          delivery_id: string
          description: string
          id: string
          incident_type: string
          is_simulated: boolean
          lat: number | null
          lng: number | null
          recommended_action: string
          reported_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_id: string
          description?: string
          id?: string
          incident_type: string
          is_simulated?: boolean
          lat?: number | null
          lng?: number | null
          recommended_action?: string
          reported_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          delivery_id?: string
          description?: string
          id?: string
          incident_type?: string
          is_simulated?: boolean
          lat?: number | null
          lng?: number | null
          recommended_action?: string
          reported_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "delivery_incidents_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: false
            referencedRelation: "deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      demand_forecasts: {
        Row: {
          area_id: string | null
          assumptions: NonNullable<Json>
          camp_id: string | null
          confidence: number
          created_at: string
          horizon_days: number
          id: string
          method: string
          product_id: string
          quantity: number
        }
        ComputedFields: never
        Insert: {
          area_id?: string | null
          assumptions?: NonNullable<Json>
          camp_id?: string | null
          confidence?: number
          created_at?: string
          horizon_days: number
          id?: string
          method?: string
          product_id: string
          quantity: number
        }
        Update: {
          area_id?: string | null
          assumptions?: NonNullable<Json>
          camp_id?: string | null
          confidence?: number
          created_at?: string
          horizon_days?: number
          id?: string
          method?: string
          product_id?: string
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "demand_forecasts_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "affected_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demand_forecasts_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "relief_camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demand_forecasts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      disasters: {
        Row: {
          affected_population: number
          created_at: string
          created_by: string | null
          description: string
          disaster_type: string
          id: string
          is_simulated: boolean
          lat: number
          lng: number
          name: string
          region: string
          severity: string
          source: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          affected_population?: number
          created_at?: string
          created_by?: string | null
          description?: string
          disaster_type: string
          id?: string
          is_simulated?: boolean
          lat: number
          lng: number
          name: string
          region?: string
          severity?: string
          source?: string
          status?: string
          updated_at?: string
        }
        Update: {
          affected_population?: number
          created_at?: string
          created_by?: string | null
          description?: string
          disaster_type?: string
          id?: string
          is_simulated?: boolean
          lat?: number
          lng?: number
          name?: string
          region?: string
          severity?: string
          source?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      hospitals: {
        Row: {
          beds: number
          id: string
          lat: number
          lng: number
          name: string
          note: string
        }
        ComputedFields: never
        Insert: {
          beds?: number
          id?: string
          lat: number
          lng: number
          name: string
          note?: string
        }
        Update: {
          beds?: number
          id?: string
          lat?: number
          lng?: number
          name?: string
          note?: string
        }
        Relationships: []
      }
      inventory: {
        Row: {
          baseline_quantity: number | null
          expiry_date: string | null
          id: string
          is_simulated: boolean
          product_id: string
          quantity: number
          reserved_quantity: number
          supplier_id: string | null
          unit_price: number | null
          updated_at: string
          warehouse_id: string | null
        }
        ComputedFields: never
        Insert: {
          baseline_quantity?: number | null
          expiry_date?: string | null
          id?: string
          is_simulated?: boolean
          product_id: string
          quantity?: number
          reserved_quantity?: number
          supplier_id?: string | null
          unit_price?: number | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Update: {
          baseline_quantity?: number | null
          expiry_date?: string | null
          id?: string
          is_simulated?: boolean
          product_id?: string
          quantity?: number
          reserved_quantity?: number
          supplier_id?: string | null
          unit_price?: number | null
          updated_at?: string
          warehouse_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_transactions: {
        Row: {
          actor_id: string | null
          created_at: string
          id: string
          inventory_id: string
          quantity_change: number
          reference_id: string | null
          reference_type: string | null
          transaction_type: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          id?: string
          inventory_id: string
          quantity_change: number
          reference_id?: string | null
          reference_type?: string | null
          transaction_type: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          id?: string
          inventory_id?: string
          quantity_change?: number
          reference_id?: string | null
          reference_type?: string | null
          transaction_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "inventory_transactions_inventory_id_fkey"
            columns: ["inventory_id"]
            isOneToOne: false
            referencedRelation: "inventory"
            referencedColumns: ["id"]
          },
        ]
      }
      manager_invites: {
        Row: {
          created_at: string
          email: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
        }
        Update: {
          created_at?: string
          email?: string
        }
        Relationships: []
      }
      mcp_tool_logs: {
        Row: {
          actor_id: string | null
          agent_key: string | null
          created_at: string
          duration_ms: number
          error: string | null
          id: string
          input: NonNullable<Json>
          output: Json | null
          run_id: string | null
          source: string
          status: string
          tool_name: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          agent_key?: string | null
          created_at?: string
          duration_ms?: number
          error?: string | null
          id?: string
          input?: NonNullable<Json>
          output?: Json | null
          run_id?: string | null
          source: string
          status: string
          tool_name: string
        }
        Update: {
          actor_id?: string | null
          agent_key?: string | null
          created_at?: string
          duration_ms?: number
          error?: string | null
          id?: string
          input?: NonNullable<Json>
          output?: Json | null
          run_id?: string | null
          source?: string
          status?: string
          tool_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "mcp_tool_logs_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "workflow_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          entity_id: string | null
          entity_type: string | null
          event: string
          id: string
          severity: string
          title: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          event: string
          id?: string
          severity?: string
          title: string
        }
        Update: {
          body?: string
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          event?: string
          id?: string
          severity?: string
          title?: string
        }
        Relationships: []
      }
      order_items: {
        Row: {
          id: string
          order_id: string
          product_id: string
          quantity: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          order_id: string
          product_id: string
          quantity: number
          unit_price?: number
        }
        Update: {
          id?: string
          order_id?: string
          product_id?: string
          quantity?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "relief_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          category: string
          essential: boolean
          id: string
          name: string
          per_person_once: number
          per_person_per_day: number
          unit: string
          unit_cost: number
          unit_weight_kg: number
        }
        ComputedFields: never
        Insert: {
          category: string
          essential?: boolean
          id?: string
          name: string
          per_person_once?: number
          per_person_per_day?: number
          unit: string
          unit_cost?: number
          unit_weight_kg?: number
        }
        Update: {
          category?: string
          essential?: boolean
          id?: string
          name?: string
          per_person_once?: number
          per_person_per_day?: number
          unit?: string
          unit_cost?: number
          unit_weight_kg?: number
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
        }
        Relationships: []
      }
      relief_camps: {
        Row: {
          area_id: string | null
          capacity: number
          created_at: string
          disaster_id: string
          id: string
          is_simulated: boolean
          lat: number
          lng: number
          name: string
          population: number
          priority: number
          status: string
        }
        ComputedFields: never
        Insert: {
          area_id?: string | null
          capacity?: number
          created_at?: string
          disaster_id: string
          id?: string
          is_simulated?: boolean
          lat: number
          lng: number
          name: string
          population?: number
          priority?: number
          status?: string
        }
        Update: {
          area_id?: string | null
          capacity?: number
          created_at?: string
          disaster_id?: string
          id?: string
          is_simulated?: boolean
          lat?: number
          lng?: number
          name?: string
          population?: number
          priority?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "relief_camps_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "affected_areas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relief_camps_disaster_id_fkey"
            columns: ["disaster_id"]
            isOneToOne: false
            referencedRelation: "disasters"
            referencedColumns: ["id"]
          },
        ]
      }
      relief_orders: {
        Row: {
          camp_id: string
          created_at: string
          created_by: string | null
          created_by_agent: string | null
          disaster_id: string | null
          id: string
          idempotency_key: string | null
          is_simulated: boolean
          priority: string
          source_type: string
          status: string
          supplier_id: string | null
          total_cost: number
          total_weight_kg: number
          updated_at: string
          warehouse_id: string | null
          workflow_run_id: string | null
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          created_at?: string
          created_by?: string | null
          created_by_agent?: string | null
          disaster_id?: string | null
          id?: string
          idempotency_key?: string | null
          is_simulated?: boolean
          priority?: string
          source_type: string
          status?: string
          supplier_id?: string | null
          total_cost?: number
          total_weight_kg?: number
          updated_at?: string
          warehouse_id?: string | null
          workflow_run_id?: string | null
        }
        Update: {
          camp_id?: string
          created_at?: string
          created_by?: string | null
          created_by_agent?: string | null
          disaster_id?: string | null
          id?: string
          idempotency_key?: string | null
          is_simulated?: boolean
          priority?: string
          source_type?: string
          status?: string
          supplier_id?: string | null
          total_cost?: number
          total_weight_kg?: number
          updated_at?: string
          warehouse_id?: string | null
          workflow_run_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "relief_orders_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "relief_camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relief_orders_disaster_id_fkey"
            columns: ["disaster_id"]
            isOneToOne: false
            referencedRelation: "disasters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relief_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relief_orders_warehouse_id_fkey"
            columns: ["warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "relief_orders_workflow_run_id_fkey"
            columns: ["workflow_run_id"]
            isOneToOne: false
            referencedRelation: "workflow_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      resource_requests: {
        Row: {
          camp_id: string
          created_at: string
          id: string
          is_simulated: boolean
          note: string
          priority: string
          product_id: string
          quantity: number
          status: string
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          created_at?: string
          id?: string
          is_simulated?: boolean
          note?: string
          priority?: string
          product_id: string
          quantity: number
          status?: string
        }
        Update: {
          camp_id?: string
          created_at?: string
          id?: string
          is_simulated?: boolean
          note?: string
          priority?: string
          product_id?: string
          quantity?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "resource_requests_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "relief_camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resource_requests_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      road_closures: {
        Row: {
          active: boolean
          disaster_id: string | null
          id: string
          is_simulated: boolean
          lat: number
          lng: number
          name: string
          radius_km: number
          reason: string
          reported_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          disaster_id?: string | null
          id?: string
          is_simulated?: boolean
          lat: number
          lng: number
          name: string
          radius_km?: number
          reason?: string
          reported_at?: string
          source?: string
        }
        Update: {
          active?: boolean
          disaster_id?: string | null
          id?: string
          is_simulated?: boolean
          lat?: number
          lng?: number
          name?: string
          radius_km?: number
          reason?: string
          reported_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "road_closures_disaster_id_fkey"
            columns: ["disaster_id"]
            isOneToOne: false
            referencedRelation: "disasters"
            referencedColumns: ["id"]
          },
        ]
      }
      routes: {
        Row: {
          change_reason: string | null
          confidence: number
          created_at: string
          dest_lat: number
          dest_lng: number
          distance_km: number
          duration_min: number
          geometry: NonNullable<Json>
          id: string
          is_simulated: boolean
          known_hazards: NonNullable<Json>
          origin_lat: number
          origin_lng: number
          provider: string
          status: string
        }
        ComputedFields: never
        Insert: {
          change_reason?: string | null
          confidence?: number
          created_at?: string
          dest_lat: number
          dest_lng: number
          distance_km?: number
          duration_min?: number
          geometry?: NonNullable<Json>
          id?: string
          is_simulated?: boolean
          known_hazards?: NonNullable<Json>
          origin_lat: number
          origin_lng: number
          provider?: string
          status?: string
        }
        Update: {
          change_reason?: string | null
          confidence?: number
          created_at?: string
          dest_lat?: number
          dest_lng?: number
          distance_km?: number
          duration_min?: number
          geometry?: NonNullable<Json>
          id?: string
          is_simulated?: boolean
          known_hazards?: NonNullable<Json>
          origin_lat?: number
          origin_lng?: number
          provider?: string
          status?: string
        }
        Relationships: []
      }
      settings: {
        Row: {
          auto_reserve_cost_limit: number
          id: boolean
          min_essential_share: number
          planning_horizon_days: number
          sim_speed_factor: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auto_reserve_cost_limit?: number
          id?: boolean
          min_essential_share?: number
          planning_horizon_days?: number
          sim_speed_factor?: number
          updated_at?: string
        }
        Update: {
          auto_reserve_cost_limit?: number
          id?: boolean
          min_essential_share?: number
          planning_horizon_days?: number
          sim_speed_factor?: number
          updated_at?: string
        }
        Relationships: []
      }
      suppliers: {
        Row: {
          address: string
          contact_email: string
          contact_phone: string
          created_at: string
          id: string
          is_simulated: boolean
          lat: number
          lead_time_hours: number
          lng: number
          name: string
          operating_status: string
          reliability: number
          verification_status: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          contact_email?: string
          contact_phone?: string
          created_at?: string
          id?: string
          is_simulated?: boolean
          lat: number
          lead_time_hours?: number
          lng: number
          name: string
          operating_status?: string
          reliability?: number
          verification_status?: string
        }
        Update: {
          address?: string
          contact_email?: string
          contact_phone?: string
          created_at?: string
          id?: string
          is_simulated?: boolean
          lat?: number
          lead_time_hours?: number
          lng?: number
          name?: string
          operating_status?: string
          reliability?: number
          verification_status?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          camp_id: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          camp_id?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          camp_id?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_roles_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "relief_camps"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_locations: {
        Row: {
          id: string
          is_simulated: boolean
          lat: number
          lng: number
          recorded_at: string
          speed_kmh: number
          vehicle_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          is_simulated?: boolean
          lat: number
          lng: number
          recorded_at?: string
          speed_kmh?: number
          vehicle_id: string
        }
        Update: {
          id?: string
          is_simulated?: boolean
          lat?: number
          lng?: number
          recorded_at?: string
          speed_kmh?: number
          vehicle_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_locations_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicles: {
        Row: {
          capacity_kg: number
          home_warehouse_id: string | null
          id: string
          incident_details: string | null
          is_simulated: boolean
          lat: number
          lng: number
          name: string
          speed_kmh: number
          status: string
          updated_at: string
          vehicle_type: string
        }
        ComputedFields: never
        Insert: {
          capacity_kg: number
          home_warehouse_id?: string | null
          id?: string
          incident_details?: string | null
          is_simulated?: boolean
          lat: number
          lng: number
          name: string
          speed_kmh?: number
          status?: string
          updated_at?: string
          vehicle_type: string
        }
        Update: {
          capacity_kg?: number
          home_warehouse_id?: string | null
          id?: string
          incident_details?: string | null
          is_simulated?: boolean
          lat?: number
          lng?: number
          name?: string
          speed_kmh?: number
          status?: string
          updated_at?: string
          vehicle_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicles_home_warehouse_id_fkey"
            columns: ["home_warehouse_id"]
            isOneToOne: false
            referencedRelation: "warehouses"
            referencedColumns: ["id"]
          },
        ]
      }
      warehouses: {
        Row: {
          address: string
          created_at: string
          id: string
          is_simulated: boolean
          lat: number
          lng: number
          name: string
        }
        ComputedFields: never
        Insert: {
          address?: string
          created_at?: string
          id?: string
          is_simulated?: boolean
          lat: number
          lng: number
          name: string
        }
        Update: {
          address?: string
          created_at?: string
          id?: string
          is_simulated?: boolean
          lat?: number
          lng?: number
          name?: string
        }
        Relationships: []
      }
      workflow_runs: {
        Row: {
          created_at: string
          current_step: number
          disaster_id: string
          error: string | null
          id: string
          started_by: string | null
          state: NonNullable<Json>
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_step?: number
          disaster_id: string
          error?: string | null
          id?: string
          started_by?: string | null
          state?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          current_step?: number
          disaster_id?: string
          error?: string | null
          id?: string
          started_by?: string | null
          state?: NonNullable<Json>
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_runs_disaster_id_fkey"
            columns: ["disaster_id"]
            isOneToOne: false
            referencedRelation: "disasters"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assign_vehicle: {
        Args: {
          p_confidence: number
          p_distance_km: number
          p_duration_min: number
          p_geometry: Json
          p_hazards: Json
          p_order_id: string
          p_provider: string
          p_vehicle_id: string
        }
        Returns: Json
      }
      confirm_delivery: {
        Args: {
          p_delivery_id: string
          p_evidence_reference: string
          p_received_quantity: number
        }
        Returns: Json
      }
      create_relief_order: {
        Args: {
          p_agent?: string
          p_camp_id: string
          p_idempotency_key?: string
          p_items: Json
          p_priority: string
          p_run_id?: string
          p_source_id: string
          p_source_type: string
        }
        Returns: Json
      }
      current_can_operate: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      current_has_access: { Args: Record<PropertyKey, never>; Returns: boolean }
      decide_approval: {
        Args: { p_approval_id: string; p_approve: boolean; p_note?: string }
        Returns: Json
      }
      delivery_progress: {
        Args: {
          d: Omit<
            Database["public"]["Tables"]["deliveries"]["Row"],
            Database["public"]["Tables"]["deliveries"]["ComputedFields"]
          >
        }
        Returns: number
      }
      execute_approved_order: {
        Args: { p_approval_id: string; p_order_id: string }
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      hold_delivery: {
        Args: { p_delivery_id: string; p_reason: string }
        Returns: Json
      }
      request_order_approval: {
        Args: { p_agent?: string; p_justification: string; p_order_id: string }
        Returns: Json
      }
      reroute_delivery: {
        Args: {
          p_added_delay_min: number
          p_confidence: number
          p_delivery_id: string
          p_distance_km: number
          p_duration_min: number
          p_geometry: Json
          p_hazards: Json
          p_origin_lat: number
          p_origin_lng: number
          p_provider: string
          p_reason: string
        }
        Returns: Json
      }
      reserve_inventory: {
        Args: { p_inventory_id: string; p_order_id: string; p_quantity: number }
        Returns: Json
      }
      reset_simulation: { Args: Record<PropertyKey, never>; Returns: undefined }
      revoke_user_access: { Args: { p_user_id: string }; Returns: undefined }
      set_recipient_camp: {
        Args: { p_camp_id: string; p_user_id: string }
        Returns: undefined
      }
      set_user_role: {
        Args: {
          p_role: Database["public"]["Enums"]["app_role"]
          p_user_id: string
        }
        Returns: undefined
      }
      update_inventory: {
        Args: {
          p_inventory_id: string
          p_quantity_change: number
          p_reference_id?: string
          p_transaction_type: string
        }
        Returns: Json
      }
      update_settings: {
        Args: {
          p_auto_reserve_cost_limit: number
          p_min_essential_share: number
          p_planning_horizon_days: number
          p_sim_speed_factor: number
        }
        Returns: undefined
      }
      write_audit: {
        Args: {
          p_action: string
          p_details: Json
          p_entity_id: string
          p_entity_type: string
        }
        Returns: undefined
      }
    }
    Enums: {
      app_role:
        | "emergency_manager"
        | "logistics_coordinator"
        | "field_recipient"
        | "observer"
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
      app_role: [
        "emergency_manager",
        "logistics_coordinator",
        "field_recipient",
        "observer",
      ],
    },
  },
} as const
