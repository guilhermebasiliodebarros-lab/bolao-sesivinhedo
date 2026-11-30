import { resolveDatabaseSettings } from './databaseSettings.js'

export const { usesDatabaseEmulator, usesSupabase, usesRealtimeDatabase, realtimeDatabaseUrl, supabaseUrl, supabasePublishableKey } = resolveDatabaseSettings(import.meta.env)
