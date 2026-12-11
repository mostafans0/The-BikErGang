import { useState } from 'react'
import { SLOT_LABEL } from '@/features/fitting-room/fit'
import { FILL_ORDER, STYLE_PRESETS, type Plan, type StylePreset } from '@/features/fitting-room/recommend'
import type { Slot } from '@/features/fitting-room/types'

export type PresetKey = 'black' | 'brand' | StylePreset | 'random'
export type ActionMessage = { text: string; tone: 'ok' | 'error'; undo: boolean }
export type MatchPreview = { anchor: Slot; plan: Plan; lockedOthers: Slot[]; includeLocked: boolean }

const PRESETS: { key: PresetKey; label: string; title: string }[] = [
  { key: 'black', label: 'All-black', title: 'Every piece in black where a black colourway exists' },
  { key: 'brand', label: 'Same brand', title: 'Everything from the brand of your jacket (or helmet)' },
  ...(Object.keys(STYLE_PRESETS) as StylePreset[]).map((k) => ({
    key: k,
    label: STYLE_PRESETS[k].label,
    title: `Pieces rated for ${STYLE_PRESETS[k].styles.join(' / ')}`,
  })),
  { key: 'random', label: 'Random', title: 'Replace everything with a random outfit' },
]

const chip =
  'border border-border px-2.5 py-1.5 text-xs transition-colors hover:border-foreground/50 focus-visible:outline-2 focus-visible:outline-[var(--color-ring)] disabled:opacity-40 disabled:hover:border-border'

/** "Style it for me": rule-based outfit actions. Every action that replaces
 *  pieces can be undone; matching shows which slots will change first. */
export function StyleAssistant(props: {
  hasHelmet: boolean
  hasJacket: boolean
  emptySlots: Slot[]
  onComplete: () => void
  onMatch: (anchor: Slot) => void
  preview: MatchPreview | null
  onPreviewIncludeLocked: (on: boolean) => void
  onPreviewApply: () => void
  onPreviewCancel: () => void
  onPreset: (key: PresetKey) => void
  onBudget: (egp: number) => void
  message: ActionMessage | null
  onUndo: () => void
}) {
  const { preview, message } = props
  const [budget, setBudget] = useState('')
  const [budgetError, setBudgetError] = useState('')
  const submitBudget = (e: React.FormEvent) => {
    e.preventDefault()
    const n = Number(budget.replace(/[^\d.]/g, ''))
    if (!n || n < 1) return setBudgetError('Enter a budget in EGP, e.g. 60000.')
    setBudgetError('')
    props.onBudget(n)
  }
  const changes = preview ? FILL_ORDER.filter((s) => preview.plan.picks[s]) : []

  return (
    <div className="border border-border bg-card p-5">
      <h2 className="font-heading text-lg font-bold">Style it for me</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Rule-based picks from the fitting-room gear: shared riding styles, colours that echo, brand and rating. Pieces you
        chose yourself are kept unless you say otherwise.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={props.onComplete}
          disabled={!props.emptySlots.length}
          className="btn-primary !min-h-10 px-4"
          title={props.emptySlots.length ? 'Fills only the empty slots' : 'Every slot is filled'}
        >
          Complete my outfit
        </button>
        <button type="button" onClick={() => props.onMatch('helmet')} disabled={!props.hasHelmet} className="btn-secondary !min-h-10 px-3">
          Match my helmet
        </button>
        <button type="button" onClick={() => props.onMatch('jacket')} disabled={!props.hasJacket} className="btn-secondary !min-h-10 px-3">
          Match my jacket
        </button>
      </div>

      {preview && (
        <div role="region" aria-label="Match preview" className="mt-3 border border-primary/60 p-3 text-xs">
          <p className="font-medium">
            {changes.length
              ? `Matching your ${SLOT_LABEL[preview.anchor].toLowerCase()} will change:`
              : preview.plan.message}
          </p>
          {changes.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-0.5 text-muted-foreground">
              {changes.map((s) => {
                const p = preview.plan.picks[s]!
                return (
                  <li key={s}>
                    <span className="text-foreground">{SLOT_LABEL[s]}</span> → {p.item.name} ({p.color.name})
                  </li>
                )
              })}
            </ul>
          )}
          <p className="mt-1.5 text-muted-foreground">
            Keeps your {SLOT_LABEL[preview.anchor].toLowerCase()}
            {!preview.includeLocked && preview.lockedOthers.length > 0
              ? ` and your picks: ${preview.lockedOthers.map((s) => SLOT_LABEL[s].toLowerCase()).join(', ')}`
              : ''}
            .
          </p>
          {preview.lockedOthers.length > 0 && (
            <label className="mt-2 flex items-center gap-2">
              <input
                type="checkbox"
                checked={preview.includeLocked}
                onChange={(e) => props.onPreviewIncludeLocked(e.target.checked)}
                className="size-4 accent-[var(--color-primary)]"
              />
              Also replace my own picks
            </label>
          )}
          <div className="mt-2.5 flex gap-2">
            <button type="button" onClick={props.onPreviewApply} disabled={!changes.length} className="btn-primary !min-h-9 px-3 text-xs">
              Apply match
            </button>
            <button type="button" onClick={props.onPreviewCancel} className="btn-secondary !min-h-9 px-3 text-xs">
              Cancel
            </button>
          </div>
        </div>
      )}

      <p className="mt-4 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">Restyle everything</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            title={p.title}
            onClick={() => props.onPreset(p.key)}
            disabled={p.key === 'brand' && !props.hasJacket && !props.hasHelmet}
            className={chip}
          >
            {p.label}
          </button>
        ))}
      </div>

      <form onSubmit={submitBudget} className="mt-4" noValidate>
        <label htmlFor="fr-budget" className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
          Outfit within budget (EGP, whole outfit)
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="fr-budget"
            value={budget}
            onChange={(e) => {
              setBudget(e.target.value)
              if (budgetError) setBudgetError('')
            }}
            inputMode="numeric"
            placeholder="60000"
            aria-invalid={!!budgetError}
            aria-describedby={budgetError ? 'fr-budget-error' : undefined}
            className="field !mt-0 !min-h-10 flex-1"
          />
          <button type="submit" className="btn-secondary !min-h-10 px-3">
            Fit budget
          </button>
        </div>
        {budgetError && (
          <p id="fr-budget-error" className="mt-1 text-xs text-destructive">
            {budgetError}
          </p>
        )}
      </form>

      {message && (
        <p
          role="status"
          className="mt-4 flex items-start gap-3 border p-2.5 text-xs"
          style={{ borderColor: message.tone === 'error' ? 'var(--color-destructive)' : 'var(--color-border)' }}
        >
          <span className="flex-1">{message.text}</span>
          {message.undo && (
            <button type="button" onClick={props.onUndo} className="font-bold text-primary hover:underline">
              Undo
            </button>
          )}
        </p>
      )}
    </div>
  )
}
