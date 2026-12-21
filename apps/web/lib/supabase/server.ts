import { createServerClient, type SetAllCookies } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@finora/core';
import { supabaseEnv } from './env';
import { cookies } from 'next/headers';

/** Supabase client for Server Components and Server Actions, signed in as the current user. */
export async function createClient(): Promise<SupabaseClient<Database>> {
  const store = await cookies();
  // @supabase/ssr 0.5 bundles older schema typings, so hand back supabase-js's own typed client.
  return createServerClient(supabaseEnv().url, supabaseEnv().key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: ((list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component: the middleware refreshes the session instead.
        }
      }) satisfies SetAllCookies
    }
  }) as unknown as SupabaseClient<Database>;
}
