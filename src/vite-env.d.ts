/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_RELAY_RANKINGS_API?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
