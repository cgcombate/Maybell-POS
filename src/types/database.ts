// src/types/database.ts
// Typed surface for the Supabase schema in supabase/migrations/0001_init.sql.
// Regenerate with: npx supabase gen types typescript --project-id <id> > src/types/database.ts

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "admin" | "cashier";
export type LedgerReason =
  | "sale"
  | "void"
  | "transfer_out"
  | "transfer_in"
  | "adjustment"
  | "initial";
export type TransferStatus = "pending" | "in_transit" | "received" | "cancelled";
export type SaleStatus = "completed" | "voided" | "pending";
export type PaymentMethod = "cash" | "card" | "ewallet" | "other";

export interface Database {
  public: {
    Tables: {
      branches: {
        Row: {
          id: string;
          name: string;
          code: string;
          is_warehouse: boolean | null;
          address: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          name: string;
          code: string;
          is_warehouse?: boolean | null;
          address?: string | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          name?: string;
          code?: string;
          is_warehouse?: boolean | null;
          address?: string | null;
          created_at?: string | null;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string;
          role: UserRole;
          branch_id: string | null;
          pin_hash: string | null;
          admin_pin_hash: string | null;
          is_active: boolean | null;
          created_at: string | null;
        };
        Insert: {
          id: string;
          full_name: string;
          role?: UserRole;
          branch_id?: string | null;
          pin_hash?: string | null;
          admin_pin_hash?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          full_name?: string;
          role?: UserRole;
          branch_id?: string | null;
          pin_hash?: string | null;
          admin_pin_hash?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
        ];
      };
      categories: {
        Row: { id: string; name: string };
        Insert: { id?: string; name: string };
        Update: { id?: string; name?: string };
        Relationships: [];
      };
      suppliers: {
        Row: { id: string; name: string; contact_info: string | null };
        Insert: { id?: string; name: string; contact_info?: string | null };
        Update: { id?: string; name?: string; contact_info?: string | null };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          sku: string;
          barcode: string | null;
          name: string;
          category_id: string | null;
          supplier_id: string | null;
          unit: string;
          cost_price: number;
          selling_price: number;
          min_stock_level: number;
          image_url: string | null;
          is_active: boolean | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          sku: string;
          barcode?: string | null;
          name: string;
          category_id?: string | null;
          supplier_id?: string | null;
          unit?: string;
          cost_price?: number;
          selling_price?: number;
          min_stock_level?: number;
          image_url?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          sku?: string;
          barcode?: string | null;
          name?: string;
          category_id?: string | null;
          supplier_id?: string | null;
          unit?: string;
          cost_price?: number;
          selling_price?: number;
          min_stock_level?: number;
          image_url?: string | null;
          is_active?: boolean | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "products_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      branch_inventory: {
        Row: {
          branch_id: string;
          product_id: string;
          quantity: number;
          updated_at: string | null;
        };
        Insert: {
          branch_id: string;
          product_id: string;
          quantity?: number;
          updated_at?: string | null;
        };
        Update: {
          branch_id?: string;
          product_id?: string;
          quantity?: number;
          updated_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "branch_inventory_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "branch_inventory_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_ledger: {
        Row: {
          id: string;
          branch_id: string;
          product_id: string;
          delta: number;
          balance_after: number;
          reason: LedgerReason;
          reference_id: string | null;
          created_by: string | null;
          notes: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          branch_id: string;
          product_id: string;
          delta: number;
          balance_after: number;
          reason: LedgerReason;
          reference_id?: string | null;
          created_by?: string | null;
          notes?: string | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          branch_id?: string;
          product_id?: string;
          delta?: number;
          balance_after?: number;
          reason?: LedgerReason;
          reference_id?: string | null;
          created_by?: string | null;
          notes?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_ledger_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_ledger_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_ledger_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      cash_shifts: {
        Row: {
          id: string;
          branch_id: string;
          cashier_id: string;
          opened_at: string | null;
          closed_at: string | null;
          starting_cash: number;
          expected_cash: number | null;
          counted_cash: number | null;
          status: string;
          notes: string | null;
        };
        Insert: {
          id?: string;
          branch_id: string;
          cashier_id: string;
          opened_at?: string | null;
          closed_at?: string | null;
          starting_cash?: number;
          expected_cash?: number | null;
          counted_cash?: number | null;
          status?: string;
          notes?: string | null;
        };
        Update: {
          id?: string;
          branch_id?: string;
          cashier_id?: string;
          opened_at?: string | null;
          closed_at?: string | null;
          starting_cash?: number;
          expected_cash?: number | null;
          counted_cash?: number | null;
          status?: string;
          notes?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "cash_shifts_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "cash_shifts_cashier_id_fkey";
            columns: ["cashier_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      pin_verification_attempts: {
        Row: {
          user_id: string;
          failed_attempts: number;
          locked_until: string | null;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          failed_attempts?: number;
          locked_until?: string | null;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          failed_attempts?: number;
          locked_until?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pin_verification_attempts_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      sales: {
        Row: {
          id: string;
          receipt_no: string;
          branch_id: string;
          cashier_id: string;
          shift_id: string | null;
          subtotal: number;
          tax_amount: number;
          discount_amount: number;
          total_amount: number;
          payment_method: PaymentMethod;
          amount_tendered: number | null;
          change_due: number | null;
          status: SaleStatus;
          voided_by: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          receipt_no: string;
          branch_id: string;
          cashier_id: string;
          shift_id?: string | null;
          subtotal: number;
          tax_amount?: number;
          discount_amount?: number;
          total_amount: number;
          payment_method?: PaymentMethod;
          amount_tendered?: number | null;
          change_due?: number | null;
          status?: SaleStatus;
          voided_by?: string | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          receipt_no?: string;
          branch_id?: string;
          cashier_id?: string;
          shift_id?: string | null;
          subtotal?: number;
          tax_amount?: number;
          discount_amount?: number;
          total_amount?: number;
          payment_method?: PaymentMethod;
          amount_tendered?: number | null;
          change_due?: number | null;
          status?: SaleStatus;
          voided_by?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "sales_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_cashier_id_fkey";
            columns: ["cashier_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sales_shift_id_fkey";
            columns: ["shift_id"];
            isOneToOne: false;
            referencedRelation: "cash_shifts";
            referencedColumns: ["id"];
          },
        ];
      };
      sale_items: {
        Row: {
          id: string;
          sale_id: string;
          product_id: string;
          quantity: number;
          unit_price: number;
          cost_price: number;
          line_total: number;
        };
        Insert: {
          id?: string;
          sale_id: string;
          product_id: string;
          quantity: number;
          unit_price: number;
          cost_price: number;
          line_total: number;
        };
        Update: {
          id?: string;
          sale_id?: string;
          product_id?: string;
          quantity?: number;
          unit_price?: number;
          cost_price?: number;
          line_total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "sale_items_sale_id_fkey";
            columns: ["sale_id"];
            isOneToOne: false;
            referencedRelation: "sales";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "sale_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_transfers: {
        Row: {
          id: string;
          reference_no: string;
          from_branch_id: string;
          to_branch_id: string;
          status: TransferStatus;
          created_by: string | null;
          received_by: string | null;
          dispatched_at: string | null;
          received_at: string | null;
          notes: string | null;
          created_at: string | null;
        };
        Insert: {
          id?: string;
          reference_no: string;
          from_branch_id: string;
          to_branch_id: string;
          status?: TransferStatus;
          created_by?: string | null;
          received_by?: string | null;
          dispatched_at?: string | null;
          received_at?: string | null;
          notes?: string | null;
          created_at?: string | null;
        };
        Update: {
          id?: string;
          reference_no?: string;
          from_branch_id?: string;
          to_branch_id?: string;
          status?: TransferStatus;
          created_by?: string | null;
          received_by?: string | null;
          dispatched_at?: string | null;
          received_at?: string | null;
          notes?: string | null;
          created_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "stock_transfers_from_branch_id_fkey";
            columns: ["from_branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_transfers_to_branch_id_fkey";
            columns: ["to_branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_transfer_items: {
        Row: {
          id: string;
          transfer_id: string;
          product_id: string;
          quantity: number;
        };
        Insert: {
          id?: string;
          transfer_id: string;
          product_id: string;
          quantity: number;
        };
        Update: {
          id?: string;
          transfer_id?: string;
          product_id?: string;
          quantity?: number;
        };
        Relationships: [
          {
            foreignKeyName: "stock_transfer_items_transfer_id_fkey";
            columns: ["transfer_id"];
            isOneToOne: false;
            referencedRelation: "stock_transfers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_transfer_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      get_user_role: { Args: Record<string, never>; Returns: UserRole | null };
      get_user_branch: { Args: Record<string, never>; Returns: string | null };
      is_admin: { Args: Record<string, never>; Returns: boolean };
      process_sale: {
        Args: {
          p_branch_id: string;
          p_cashier_id: string;
          p_shift_id: string;
          p_receipt_no: string;
          p_payment_method: PaymentMethod;
          p_tax_amount: number;
          p_discount_amount: number;
          p_amount_tendered: number | null;
          p_items: Json;
          p_discount_admin_pin?: string | null;
        };
        Returns: string | null;
      };
      dispatch_transfer: {
        Args: { p_transfer_id: string; p_user_id: string };
        Returns: undefined;
      };
      receive_transfer: {
        Args: { p_transfer_id: string; p_user_id: string };
        Returns: undefined;
      };
      adjust_stock: {
        Args: {
          p_branch_id: string;
          p_product_id: string;
          p_delta: number;
          p_reason: string;
          p_notes?: string | null;
        };
        Returns: number;
      };
      void_sale: {
        Args: {
          p_sale_id: string;
          p_reason: string;
          p_approved_by: string;
          p_admin_pin?: string | null;
        };
        Returns: string | null;
      };
      close_cash_shift: {
        Args: {
          p_shift_id: string;
          p_counted_cash: number;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      verify_admin_pin: {
        Args: {
          p_pin: string;
          p_admin_id?: string | null;
        };
        Returns: string | null;
      };
      update_admin_pin: {
        Args: { p_new_pin: string };
        Returns: undefined;
      };
      safe_delete_product: {
        Args: { p_product_id: string };
        Returns: string;
      };
      safe_delete_branch: {
        Args: { p_branch_id: string };
        Returns: string;
      };
      admin_reset_store_data: {
        Args: { p_admin_pin: string; p_scope: string };
        Returns: Json;
      };
    };
    Enums: {
      user_role: UserRole;
      ledger_reason: LedgerReason;
      transfer_status: TransferStatus;
      sale_status: SaleStatus;
      payment_method: PaymentMethod;
    };
    CompositeTypes: { [_ in never]: never };
  };
}

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];
export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];
