import { LIMITS } from '../../../supabase/functions/_shared/adRules.ts'
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from '../icons'

export interface EditableField {
  id: string
  label: string
  value: string
}

let nextId = 1
export const newField = (label = '', value = ''): EditableField => ({ id: `f${nextId++}`, label, value })

export function FieldsEditor({
  fields,
  onChange,
  errors,
}: {
  fields: EditableField[]
  onChange: (f: EditableField[]) => void
  errors: Record<string, string | undefined>
}) {
  const update = (i: number, patch: Partial<EditableField>) => onChange(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)))
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= fields.length) return
    const next = fields.slice()
    ;[next[i], next[j]] = [next[j], next[i]]
    onChange(next)
  }
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <span className="label !mb-0">Custom fields</span>
        <span className="text-xs text-white/40">
          {fields.length}/{LIMITS.fieldsMax}
        </span>
      </div>
      <ol className="space-y-2">
        {fields.map((f, i) => (
          <li key={f.id} className="rounded-xl border border-white/8 bg-white/[0.02] p-2.5">
            <div className="flex gap-2">
              <div className="grid flex-1 gap-2 sm:grid-cols-[0.8fr_1.2fr]">
                <input
                  className="field !py-2 text-sm"
                  placeholder="Label (e.g. Price)"
                  value={f.label}
                  maxLength={LIMITS.fieldLabelMax}
                  aria-label={`Field ${i + 1} label`}
                  aria-invalid={!!errors[`field_${i}_label`]}
                  onChange={(e) => update(i, { label: e.target.value })}
                />
                <input
                  className="field !py-2 text-sm"
                  placeholder="Value (e.g. From ৳499)"
                  value={f.value}
                  maxLength={LIMITS.fieldValueMax}
                  aria-label={`Field ${i + 1} value`}
                  aria-invalid={!!errors[`field_${i}_value`]}
                  onChange={(e) => update(i, { value: e.target.value })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <button type="button" className="rounded-md p-1 text-white/50 hover:bg-white/10 hover:text-white disabled:opacity-25" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move field ${i + 1} up`}>
                  <ArrowUpIcon width={15} height={15} />
                </button>
                <button type="button" className="rounded-md p-1 text-white/50 hover:bg-white/10 hover:text-white disabled:opacity-25" onClick={() => move(i, 1)} disabled={i === fields.length - 1} aria-label={`Move field ${i + 1} down`}>
                  <ArrowDownIcon width={15} height={15} />
                </button>
              </div>
              <button type="button" className="self-start rounded-md p-1.5 text-white/50 hover:bg-rose-500/15 hover:text-rose-300" onClick={() => onChange(fields.filter((_, j) => j !== i))} aria-label={`Remove field ${i + 1}`}>
                <TrashIcon width={15} height={15} />
              </button>
            </div>
            {(errors[`field_${i}_label`] || errors[`field_${i}_value`]) && (
              <p className="mt-1.5 text-xs text-rose-300">{errors[`field_${i}_label`] ?? errors[`field_${i}_value`]}</p>
            )}
          </li>
        ))}
      </ol>
      {fields.length < LIMITS.fieldsMax && (
        <button type="button" className="btn-ghost mt-2 !py-2 text-xs" onClick={() => onChange([...fields, newField()])}>
          <PlusIcon width={14} height={14} /> Add field
        </button>
      )}
    </div>
  )
}
