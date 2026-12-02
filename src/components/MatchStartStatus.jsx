export default function MatchStartStatus({ messages }) {
  return <div className={`match-start-status ${messages.length ? 'schedule-warning' : 'alert alert-success'}`} role="status">
    {messages.length ? <>
      <strong>O que falta para iniciar</strong>
      <ul>{messages.map((message) => <li key={message}>{message}</li>)}</ul>
    </> : <strong>Tudo pronto para iniciar.</strong>}
  </div>
}
