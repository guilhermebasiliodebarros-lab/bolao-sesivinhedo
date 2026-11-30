import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { SUPPORT_ONLY_MODE, SUPPORT_EMAIL, isSupportAccount, supportProfile } from '../src/config/eventAccess.js'

const calls = []
globalThis.__supportAuth = {
  createUserWithEmailAndPassword: async () => { throw new Error('Cadastro não deve chegar ao Firebase') },
  onAuthStateChanged: () => {},
  signInWithEmailAndPassword: async (_auth, email) => { calls.push(email); return { user: { uid: 'support', email } } },
  signOut: async () => {},
  updateProfile: async () => {},
  createMasterProfile: async () => { throw new Error('Não deve criar perfil') },
  createParticipantProfile: async () => { throw new Error('Não deve criar participante') },
  getUserProfile: async () => { throw new Error('Não deve consultar o Firestore') },
}
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith('/services/authService.js')) {
      if (specifier === './firebase.js') return { url: 'test:support-config', shortCircuit: true }
      if (specifier === 'firebase/auth' || specifier === './firestoreService.js') return { url: 'test:support-sdk', shortCircuit: true }
    }
    return next(specifier, context)
  },
  load(url, context, next) {
    if (url === 'test:support-config') return { format: 'module', source: 'export const auth = {}', shortCircuit: true }
    if (url === 'test:support-sdk') return { format: 'module', source: Object.keys(globalThis.__supportAuth).map((name) => `export const ${name} = globalThis.__supportAuth.${name}`).join('\n'), shortCircuit: true }
    return next(url, context)
  },
})
const { loginWithEmail, registerParticipant } = await import('../src/services/authService.js')

test('emergency access identifies only the existing Suporte account and grants no ranking participation', () => {
  assert.equal(SUPPORT_ONLY_MODE, true)
  assert.equal(isSupportAccount({ email: ` ${SUPPORT_EMAIL.toUpperCase()} ` }), true)
  assert.equal(isSupportAccount({ email: 'other@example.com', displayName: 'Suporte', role: 'master' }), false)
  assert.equal(isSupportAccount(null), false)
  assert.equal(supportProfile({ uid: 'support', email: SUPPORT_EMAIL }).participaRanking, false)
  const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8')
  assert.match(rules, /function supportOnlyMode\(\)\s*\{\s*return true;/)
  assert.ok(rules.includes(SUPPORT_EMAIL))
})

test('Suporte signs in without consuming a Firestore profile read', async () => {
  const result = await loginWithEmail({ email: ' SUPORTE ', password: 'test' })
  assert.equal(result.profile.role, 'master')
  assert.deepEqual(calls.splice(0), [SUPPORT_EMAIL])
})

test('participants, consultation and new registrations are stopped before calling Firebase', async () => {
  for (const email of ['participant@example.com', 'sesivinhedo', 'other-master@example.com']) {
    await assert.rejects(loginWithEmail({ email, password: 'test' }), /temporariamente suspensos/)
  }
  await assert.rejects(registerParticipant({ nome: 'Participante', email: 'participant@example.com', password: 'test' }), /temporariamente suspensos/)
  assert.deepEqual(calls, [])
})
