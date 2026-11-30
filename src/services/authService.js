import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'
import { auth } from './firebase.js'
import { createMasterProfile, createParticipantProfile, getUserProfile } from './firestoreService.js'
import { EVENT_PAUSED_MESSAGE, isSupportAccount, SUPPORT_ONLY_MODE, supportProfile } from '../config/eventAccess.js'

const LOGIN_ALIASES = {
  suporte: 'suporte@bolao-sesivinhedo.local',
  sesivinhedo: 'sesivinhedo@interclasse-sesivinhedo.local',
}

function ensureAuth() {
  if (!auth) {
    throw new Error('Configure o Firebase para usar login e cadastro.')
  }

  return auth
}

function resolveLoginEmail(value) {
  const login = String(value || '').trim().toLowerCase()

  return LOGIN_ALIASES[login] || login
}

function isMasterLogin(email) {
  return LOGIN_ALIASES.suporte === String(email || '').trim().toLowerCase()
}

export function watchAuthState(callback) {
  if (!auth) {
    callback(null)
    return () => {}
  }

  return onAuthStateChanged(auth, callback)
}

export async function registerParticipant({ nome, name, email, password, avatarUrl }) {
  if (SUPPORT_ONLY_MODE) throw new Error(EVENT_PAUSED_MESSAGE)
  const firebaseAuth = ensureAuth()
  const displayName = String(nome || name || '').trim()
  const photoURL = String(avatarUrl || '').trim()

  if (!displayName) {
    throw new Error('Informe seu nome para cadastrar.')
  }

  const credential = await createUserWithEmailAndPassword(firebaseAuth, email, password)
  await updateProfile(credential.user, { displayName, ...(photoURL ? { photoURL } : {}) })
  await createParticipantProfile(credential.user, displayName, photoURL)

  return {
    user: credential.user,
    profile: await getUserProfile(credential.user.uid),
  }
}

export async function loginWithEmail({ email, password }) {
  const firebaseAuth = ensureAuth()
  const resolvedEmail = resolveLoginEmail(email)
  if (SUPPORT_ONLY_MODE && !isSupportAccount({ email: resolvedEmail })) throw new Error(EVENT_PAUSED_MESSAGE)
  const credential = await signInWithEmailAndPassword(firebaseAuth, resolvedEmail, password)
  if (SUPPORT_ONLY_MODE) {
    if (!isSupportAccount(credential.user)) {
      await signOut(firebaseAuth)
      throw new Error(EVENT_PAUSED_MESSAGE)
    }
    return { user: credential.user, profile: supportProfile(credential.user) }
  }
  let profile = await getUserProfile(credential.user.uid)

  if (!profile) {
    if (resolvedEmail === LOGIN_ALIASES.sesivinhedo) {
      await signOut(firebaseAuth)
      throw new Error('A conta de consulta ainda não foi configurada pela organização.')
    }
    const fallbackName = credential.user.displayName || credential.user.email?.split('@')[0] || 'Participante'
    if (isMasterLogin(resolvedEmail)) {
      await createMasterProfile(credential.user, 'Suporte')
    } else {
      await createParticipantProfile(credential.user, fallbackName)
    }
    profile = await getUserProfile(credential.user.uid)
  }

  return {
    user: credential.user,
    profile,
  }
}

export async function logoutUser() {
  if (!auth) {
    return
  }

  await signOut(auth)
}
