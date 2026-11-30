// Public client configuration. Access is enforced by Supabase RLS, never by this key.
export const officialSupabase = Object.freeze({
  url: 'https://sfzwzztusexnwiqrqkti.supabase.co',
  publishableKey: 'sb_publishable_8arJBMKJ1Ja91JHyYM3Oig_NzSVo-00',
})

export function resolveDatabaseSettings(env = {}) {
  const usesDatabaseEmulator = Boolean(env.DEV && env.MODE === 'rehearsal')
  // Cloudflare builds do not receive this computer's ignored .env.local file.
  // Production must never fall back to the exhausted Firestore database.
  const usesSupabase = !usesDatabaseEmulator && Boolean(env.PROD || env.VITE_DATABASE_BACKEND === 'supabase' || (env.DEV && !env.VITE_DATABASE_BACKEND))
  const usesRealtimeDatabase = !usesSupabase && (env.VITE_DATABASE_BACKEND === 'realtime' || (usesDatabaseEmulator && env.VITE_DATABASE_BACKEND === 'supabase'))
  return {
    usesDatabaseEmulator,
    usesSupabase,
    usesRealtimeDatabase,
    realtimeDatabaseUrl: env.VITE_FIREBASE_DATABASE_URL || '',
    supabaseUrl: env.VITE_SUPABASE_URL || officialSupabase.url,
    supabasePublishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY || officialSupabase.publishableKey,
  }
}
