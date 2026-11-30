import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/services/firebase.js')) {
      if (specifier.startsWith('firebase/')) return { url: `test:${specifier}`, shortCircuit: true }
      if (specifier === '../config/database.js') return { url: 'test:database', shortCircuit: true }
      if (specifier === '../config/rehearsal.js') return { url: 'test:rehearsal', shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'test:database') return { format: 'module', source: 'export const usesSupabase = true', shortCircuit: true }
    if (url === 'test:rehearsal') return { format: 'module', source: "export const isRehearsal = false; export const REHEARSAL_PROJECT = 'demo-test'", shortCircuit: true }
    if (url === 'test:firebase/app') return { format: 'module', source: 'export const initializeApp = () => ({name:"test-app"})', shortCircuit: true }
    if (url === 'test:firebase/auth') return { format: 'module', source: 'export const getAuth = (app) => ({app}); export const connectAuthEmulator = () => {}', shortCircuit: true }
    if (url === 'test:firebase/firestore') return { format: 'module', source: 'export const initializeFirestore = () => {throw new Error("Firestore must stay disconnected")}; export const connectFirestoreEmulator = () => {}', shortCircuit: true }
    if (url === 'test:firebase/functions') return { format: 'module', source: 'export const getFunctions = () => {throw new Error("Cloud Functions must stay disconnected")}; export const connectFunctionsEmulator = () => {}', shortCircuit: true }
    const loaded = next(url, context)
    if (url.endsWith('/services/firebase.js')) {
      const env = Object.fromEntries(['API_KEY', 'AUTH_DOMAIN', 'PROJECT_ID', 'STORAGE_BUCKET', 'MESSAGING_SENDER_ID', 'APP_ID'].map((name) => [`VITE_FIREBASE_${name}`, 'test-value']))
      return { ...loaded, source: String(loaded.source).replaceAll('import.meta.env', `(${JSON.stringify(env)})`) }
    }
    return loaded
  },
})

test('Supabase operation retains Firebase login without initializing Firestore or Cloud Functions', async () => {
  const { app, auth, db, cloudFunctions } = await import('../src/services/firebase.js')
  assert.equal(auth.app, app)
  assert.equal(db.app, app)
  assert.equal(cloudFunctions, null)
})
