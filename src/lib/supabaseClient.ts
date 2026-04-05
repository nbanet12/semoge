import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

let client: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(url?.trim() && anonKey?.trim());
}

export function getSupabase(): SupabaseClient {
  const u = url?.trim();
  const k = anonKey?.trim();
  if (!u || !k) {
    throw new Error(
      "Supabase 환경변수가 없습니다. VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY 를 설정하세요.",
    );
  }
  if (!client) {
    client = createClient(u, k);
  }
  return client;
}

export const CATCHMIND_BUCKET = "catchmind-drawings";
