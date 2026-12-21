/**
 * Supabase schema types, hand-written to mirror supabase/migrations/*.sql.
 * Money columns are bigint centavos; PostgREST returns them as JSON numbers.
 * Keep in sync with the migrations, or replace with `supabase gen types typescript`.
 */

type Row<T> = T;
/** Columns with a default (or trigger) become optional on insert. */
type Table<R, Optional extends keyof R> = {
  Row: Row<R>;
  Insert: Omit<R, Optional> & Partial<Pick<R, Optional>>;
  Update: Partial<R>;
  Relationships: [];
};

export type Database = {
  public: {
    Tables: {
      profiles: Table<
        {
          user_id: string;
          full_name: string;
          school: string;
          time_zone: string;
          next_allowance_on: string | null;
          allowance_label: string;
          created_at: string;
        },
        'full_name' | 'school' | 'time_zone' | 'next_allowance_on' | 'allowance_label' | 'created_at'
      >;
      wallets: Table<
        {
          id: string;
          user_id: string;
          name: string;
          kind: 'cash' | 'ewallet' | 'bank';
          opening_balance: number;
          balance: number;
          spendable: boolean;
          created_at: string;
        },
        'id' | 'user_id' | 'opening_balance' | 'balance' | 'spendable' | 'created_at'
      >;
      transactions: Table<
        {
          id: string;
          user_id: string;
          wallet_id: string;
          kind: 'income' | 'expense';
          category: string;
          amount: number;
          title: string;
          note: string | null;
          occurred_on: string;
          created_at: string;
        },
        'id' | 'user_id' | 'note' | 'occurred_on' | 'created_at'
      >;
      transfers: Table<
        {
          id: string;
          user_id: string;
          from_wallet: string;
          to_wallet: string;
          amount: number;
          note: string | null;
          occurred_on: string;
          created_at: string;
        },
        'id' | 'user_id' | 'note' | 'occurred_on' | 'created_at'
      >;
      budgets: Table<
        {
          id: string;
          user_id: string;
          category: string;
          period: 'weekly' | 'monthly';
          limit_amount: number;
          created_at: string;
        },
        'id' | 'user_id' | 'created_at'
      >;
      goals: Table<
        {
          id: string;
          user_id: string;
          name: string;
          target: number;
          saved: number;
          target_date: string | null;
          reached_on: string | null;
          created_at: string;
        },
        'id' | 'user_id' | 'saved' | 'target_date' | 'reached_on' | 'created_at'
      >;
      goal_entries: Table<
        {
          id: string;
          user_id: string;
          goal_id: string;
          amount: number;
          label: string;
          occurred_on: string;
          created_at: string;
        },
        'id' | 'user_id' | 'label' | 'occurred_on' | 'created_at'
      >;
      bills: Table<
        {
          id: string;
          user_id: string;
          name: string;
          amount: number;
          due_on: string;
          created_at: string;
        },
        'id' | 'user_id' | 'created_at'
      >;
      debts: Table<
        {
          id: string;
          user_id: string;
          transaction_id: string;
          person: string;
          amount: number;
          settled_on: string | null;
          created_at: string;
        },
        'id' | 'user_id' | 'settled_on' | 'created_at'
      >;
      recurring_rules: Table<
        {
          id: string;
          user_id: string;
          wallet_id: string;
          kind: 'income' | 'expense';
          category: string;
          amount: number;
          title: string;
          frequency: 'daily' | 'weekly' | 'monthly';
          next_run_on: string;
          start_on: string;
          active: boolean;
          created_at: string;
        },
        'id' | 'user_id' | 'start_on' | 'active' | 'created_at'
      >;
    };
    Views: { [_ in never]: never };
    Functions: {
      seed_demo_data: { Args: Record<PropertyKey, never>; Returns: undefined };
      /** Creates every recurring transaction that has come due; returns how many. */
      run_recurring_rules: { Args: Record<PropertyKey, never>; Returns: number };
      /** Marks one person's open debts settled and records one income transaction; returns the total. */
      settle_debts: { Args: { p_debt_ids: string[]; p_wallet_id: string }; Returns: number };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
