import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { config } from "../config";

const storage = {
  async getItem(key: string): Promise<string | null> {
    const r = await browser.storage.local.get(key);
    const v = r[key];
    return typeof v === "string" ? v : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await browser.storage.local.set({ [key]: value });
  },
  async removeItem(key: string): Promise<void> {
    await browser.storage.local.remove(key);
  },
};

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        storage,
        storageKey: "rkjh-auth",
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
    });
  }
  return client;
}

export async function accessToken(): Promise<string | null> {
  const { data } = await supabase().auth.getSession();
  return data.session?.access_token ?? null;
}

export async function signOut() {
  await supabase().auth.signOut({ scope: "local" }).catch(() => undefined);
  await browser.storage.local.remove("rkjh-auth");
}
