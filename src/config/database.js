export const usesRealtimeDatabase = import.meta.env?.VITE_DATABASE_BACKEND === 'realtime'
export const realtimeDatabaseUrl = import.meta.env?.VITE_FIREBASE_DATABASE_URL || ''
export const usesDatabaseEmulator = import.meta.env?.DEV && import.meta.env?.MODE === 'rehearsal'
