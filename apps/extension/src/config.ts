function req(name: string, v: string | undefined): string {
  if (!v) throw new Error(`Saknar byggvariabel ${name}. Se README.`);
  return v.replace(/\/+$/, "");
}

export const config = {
  proxyUrl: req("WXT_PUBLIC_PROXY_URL", import.meta.env.WXT_PUBLIC_PROXY_URL),
  supabaseUrl: req("WXT_PUBLIC_SUPABASE_URL", import.meta.env.WXT_PUBLIC_SUPABASE_URL),
  supabaseAnonKey: req("WXT_PUBLIC_SUPABASE_ANON_KEY", import.meta.env.WXT_PUBLIC_SUPABASE_ANON_KEY),
  isDev: import.meta.env.DEV,
};
