import { z } from 'zod'
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/)
/**
 * Postgres cannot store NUL characters or half of an emoji, and refuses the whole save. Both can come from
 * pasted text, a PDF, or an input cut at its limit. Cleaned here, so the app and the API agree on the result.
 */
const text = z
  .string()
  .transform((s) => s.replaceAll('\0', '').replace(/\p{Surrogate}/gu, '\ufffd'))
  .pipe(z.string().max(2000))
export const workspace = z
  .object({
    active: id,
    terms: z
      .array(
        z.object({
          id,
          name: text,
          start: text,
          past: z.boolean(),
          scale: z
            .array(z.object({ grade: z.number(), min: z.number() }))
            .max(20)
            .optional(),
          calendar: z
            .object({
              view: z.enum(['week', 'month']),
              completed: z.boolean(),
              weekends: z.boolean().nullable(),
              hidden: z.array(z.enum(['classes', 'assignments', 'exams', 'todos'])),
            })
            .optional(),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine((w) => w.terms.some((t) => t.id === w.active) && new Set(w.terms.map((t) => t.id)).size === w.terms.length)
export type Workspace = z.infer<typeof workspace>

export const firstWorkspace: Workspace = { active: 'first', terms: [{ id: 'first', name: 'Term 1', start: '', past: false }] }

// A stale profile is a set of edits relative to its original snapshot. Never
// interpret a missing term as deletion. Activation also controls reminder sources.
export function mergeWorkspace(current: Workspace, incoming: Workspace, base?: Workspace) {
  const terms = new Map(current.terms.map((t) => [t.id, t]))
  const prior = new Map(base?.terms.map((t) => [t.id, t]))
  const activating = base && incoming.active !== base.active
  const conflict = !!activating && current.active !== base.active && current.active !== incoming.active
  for (const term of incoming.terms) {
    const saved = terms.get(term.id),
      before = prior.get(term.id)
    if (!saved) {
      terms.set(term.id, term)
      continue
    }
    if (!before) continue
    const patch = Object.fromEntries(
      Object.entries(term).filter(
        ([key, value]) => key !== 'past' && JSON.stringify(value) !== JSON.stringify(before[key as keyof typeof term]),
      ),
    )
    terms.set(term.id, { ...saved, ...patch })
  }
  const active = activating && !conflict ? incoming.active : current.active
  if (active !== current.active) terms.set(current.active, { ...terms.get(current.active)!, past: true })
  terms.set(active, { ...terms.get(active)!, past: false })
  return { conflict, value: { active, terms: [...terms.values()] } }
}
