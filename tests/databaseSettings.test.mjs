import { test } from 'node:test'
import assert from 'node:assert/strict'
import { officialSupabase, resolveDatabaseSettings } from '../src/config/databaseSettings.js'

test('Cloudflare production uses the official Supabase project without local environment variables', () => {
  for (const backend of [undefined, 'firestore', 'realtime', 'supabase']) {
    const settings = resolveDatabaseSettings({ PROD: true, MODE: 'production', VITE_DATABASE_BACKEND: backend })
    assert.equal(settings.usesSupabase, true)
    assert.equal(settings.usesRealtimeDatabase, false)
    assert.equal(settings.usesDatabaseEmulator, false)
    assert.equal(settings.supabaseUrl, officialSupabase.url)
    assert.equal(settings.supabasePublishableKey, officialSupabase.publishableKey)
  }
})

test('local rehearsal stays isolated from Supabase while explicit client configuration is respected', () => {
  const rehearsal = resolveDatabaseSettings({ DEV: true, MODE: 'rehearsal', VITE_DATABASE_BACKEND: 'supabase' })
  assert.equal(rehearsal.usesDatabaseEmulator, true)
  assert.equal(rehearsal.usesSupabase, false)
  assert.equal(rehearsal.usesRealtimeDatabase, true)
  const custom = resolveDatabaseSettings({ PROD: true, VITE_SUPABASE_URL: 'https://other.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_other' })
  assert.equal(custom.supabaseUrl, 'https://other.supabase.co')
  assert.equal(custom.supabasePublishableKey, 'sb_publishable_other')
})
