import { lazy, Suspense, useId, useRef, useState } from 'react'
import useModalDialog from '../hooks/useModalDialog.js'

const ResultImpactPanel = lazy(() => import('./ResultImpactPanel.jsx'))

export default function ConfirmationDialog({ title, description, confirmLabel, busy, onClose, onConfirm, impact }) {
  const ref = useRef(null)
  const [impactReady, setImpactReady] = useState(!impact)
  const titleId = useId(), descriptionId = useId()
  useModalDialog(ref)
  const heading = <div className="confirm-modal-content">
    {!impact ? <span className="eyebrow">Confirmação</span> : null}
    <h2 id={titleId}>{title}</h2>
    <p id={descriptionId}>{description}</p>
  </div>
  return <dialog ref={ref} className={`confirmation-dialog${impact ? ' has-impact' : ''}`} aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }} onKeyDown={(event) => {
    if (event.key !== 'Tab') return
    const controls = [...ref.current.querySelectorAll('button:not(:disabled), summary, input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')].filter((control) => control.getClientRects().length)
    const first = controls[0], last = controls.at(-1)
    if (!first || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
      event.preventDefault(); (event.shiftKey ? last : first)?.focus()
    }
  }} onClick={(event) => {
    if (busy || event.target !== ref.current) return
    const bounds = ref.current.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose()
  }}>
    <section className="confirm-modal">
      {impact ? <div className="confirm-modal-body">
        {heading}
        <Suspense fallback={<p className="impact-loading" role="status">Carregando a prévia do resultado…</p>}>
          <ResultImpactPanel game={impact.game} candidate={impact.candidate} onReady={setImpactReady} />
        </Suspense>
      </div> : <><div className="confirm-modal-mark" aria-hidden="true" />{heading}</>}
      <div className="modal-actions"><button className="btn btn-outline" type="button" autoFocus disabled={busy} onClick={onClose}>Cancelar</button><button className="btn btn-primary" type="button" disabled={busy || !impactReady} onClick={onConfirm}>{busy ? 'Processando…' : confirmLabel}</button></div>
    </section>
  </dialog>
}
