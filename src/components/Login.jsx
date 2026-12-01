import { useState } from 'react'
import { COPY } from '../content/copy.js'
import { useAuth } from '../context/useAuth.js'
import { SUPPORT_ONLY_MODE } from '../config/eventAccess.js'

export default function Login({ onNavigate, onSuccess }) {
  const { login } = useAuth()
  const [form, setForm] = useState({ email: SUPPORT_ONLY_MODE ? 'Suporte' : '', password: '' })
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const consultationLogin = ['sesivinhedo', 'sesivinhedo@interclasse-sesivinhedo.local'].includes(form.email.trim().toLowerCase())

  const updateField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setMessage('')

    if (!form.email || !form.password) {
      setMessage(COPY.auth.login.missingFields)
      return
    }

    try {
      setLoading(true)
      const result = await login(form)
      onSuccess(result.profile?.role === 'viewer' ? 'calendario' : result.profile?.role === 'master' ? 'admin' : 'dashboard')
    } catch (error) {
      setMessage(error.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="auth-page">
      <div className="auth-card">
        <span className="eyebrow">{SUPPORT_ONLY_MODE ? 'Operação do Interclasse' : consultationLogin ? 'Acesso somente para consulta' : COPY.auth.login.eyebrow}</span>
        <h1>{SUPPORT_ONLY_MODE ? 'Acesso Suporte' : consultationLogin ? 'Consultar o Interclasse' : COPY.auth.login.title}</h1>
        <p>{SUPPORT_ONLY_MODE ? 'A organização entra com a conta Suporte para operar os jogos e placares. Para acompanhar o Interclasse, abra o link de consulta enviado à sua equipe.' : consultationLogin ? 'Visualize calendário, chaveamento, simulador, regulamentos e estatísticas do Interclasse.' : COPY.auth.login.description}</p>

        <form className="form-stack" onSubmit={handleSubmit}>
          <label>
            {COPY.auth.login.emailLabel}
            <input
              type="text"
              value={form.email}
              onChange={(event) => updateField('email', event.target.value)}
              placeholder={COPY.auth.login.emailPlaceholder}
              autoComplete="username"
              readOnly={SUPPORT_ONLY_MODE}
              required
            />
          </label>
          <label>
            {COPY.auth.login.passwordLabel}
            <input
              type="password"
              value={form.password}
              onChange={(event) => updateField('password', event.target.value)}
              placeholder={COPY.auth.login.passwordPlaceholder}
              autoComplete="current-password"
              required
            />
          </label>

          {message ? <div className="alert alert-error">{message}</div> : null}

          <button className="btn btn-primary btn-full" type="submit" disabled={loading}>
            {loading ? COPY.auth.login.loading : COPY.actions.entrar}
          </button>
        </form>

        {!SUPPORT_ONLY_MODE && !consultationLogin ? <p className="auth-switch">
          {COPY.auth.login.switchText}
          <button type="button" onClick={() => onNavigate('cadastro')}>
            {COPY.actions.criarCadastro}
          </button>
        </p> : null}
      </div>
    </section>
  )
}
