export const usesDatabaseEmulator = import.meta.env?.DEV && import.meta.env?.MODE === 'rehearsal'
export const usesSupabase = import.meta.env?.VITE_DATABASE_BACKEND === 'supabase' && !usesDatabaseEmulator
export const usesRealtimeDatabase = import.meta.env?.VITE_DATABASE_BACKEND === 'realtime' || (usesDatabaseEmulator && import.meta.env?.VITE_DATABASE_BACKEND === 'supabase')
export const realtimeDatabaseUrl = import.meta.env?.VITE_FIREBASE_DATABASE_URL || ''
export const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL || ''
export const supabasePublishableKey = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || ''
