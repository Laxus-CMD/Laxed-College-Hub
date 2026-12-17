import { Check, Clock3, Play, Plus, Trash2, NotebookText, CalendarClock } from 'lucide-react'
import { useUiStore } from '@/store/useUiStore'
import { IconButton } from '@/components/ui/Button'
import { useState } from 'react'
import { useGradeStore, useScheduleStore, useTaskStore, useNoteStore } from '@/store/scoped'
import { useNoteStore as allNotes } from '@/store/useNoteStore'
import { Button } from '@/components/ui/Button'
import { focus } from './focus'
import { useNow } from '@/lib/useNow'
import { navigate } from '@/lib/route'
import { parseLocalIso, toLocalIso } from '@/lib/time'
import { neededAverage, minPercentFor } from '@/features/grades/gradeMath'
import { planWindow, split } from './plan'
import type { Study } from '../../shared/workspace'
import type { Task } from '@/types'

export default function Planner({ close, initial = '' }: { close: () => void; initial?: string }) {
  const { tasks, updateTask, addTask } = useTaskStore()
  const { sessions, courses } = useScheduleStore()
  const grades = useGradeStore()
  const notes = useNoteStore((s) => s.notes)
  const library = allNotes((s) => s.notes)
  const [ids, select] = useState<string[]>(initial ? [initial] : [])
  const [budget, set] = useState(120)
  const [start, when] = useState(() => toLocalIso(new Date(Date.now() + 600000)))
  const now = useNow(60000)
  const [custom, edit] = useState<Record<string, number>>({})
  const [drafts, write] = useState<Record<string, string>>({})
  const [material, read] = useState('')
  const exams = tasks
    .filter((t) => !t.done && !t.study?.parent && (t.kind === 'assignment' || /quiz|test|exam/i.test(t.title) || t.id === initial))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'))
  const chosen = exams.filter((t) => ids.includes(t.id))
  const blocks = (t: Task) => tasks.filter((b) => b.study?.parent === t.id)
  const moved = (t: Task) => blocks(t).filter((b) => !b.done && b.study?.plannedFor !== (t.due ?? ''))
  const suggested = start ? split(chosen, budget, start) : []
  const amounts = chosen.map((t, i) => custom[t.id] ?? suggested[i] ?? 0)
  const replaced = chosen.map((t, i) => (amounts[i] > 0 ? moved(t)[0]?.id : undefined))
  const { available, limit } = planWindow(start, sessions, tasks, replaced, now)
  const used = amounts.reduce((a, b) => a + b, 0)
  const plan = chosen.map((t, i) => {
    const minutes = custom[t.id] ?? suggested[i] ?? 0
    const due = start ? toLocalIso(new Date(+parseLocalIso(start) + amounts.slice(0, i).reduce((a, b) => a + b, 0) * 60000)) : ''
    return { t, due, minutes, late: !!(start && t.due && +parseLocalIso(due) + minutes * 60000 > +parseLocalIso(t.due)) }
  })
  const save = (t: Task, topics: Study['topics']) => {
    updateTask(t.id, { study: { ...t.study, topics } })
    edit({})
  }
  const confirm = () => {
    if (used > planWindow(start, sessions, tasks, replaced).limit) {
      useUiStore.getState().showToast({ message: 'That time is no longer available. Choose a later start.' })
      return
    }
    for (const { t, due, minutes } of plan) {
      if (!minutes) continue
      const old = moved(t)[0]
      const data = { due, estimate: minutes, study: { parent: t.id, plannedFor: t.due ?? '' } }
      if (old) updateTask(old.id, data)
      else addTask({ ...data, title: 'Study · ' + t.title, kind: 'todo', courseId: t.courseId })
    }
    useUiStore.getState().showToast({ message: 'Study plan saved.' })
    close()
    navigate('assignments')
  }
  const disabled =
    !used || used > Math.min(budget, limit) || plan.some((p) => p.minutes && (p.minutes < 5 || !Number.isInteger(p.minutes) || p.late))
  const dateLabel = (value?: string) =>
    value ? parseLocalIso(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : 'No deadline'
  const courseOf = (t: Task) => courses.find((c) => c.id === t.courseId)
  return (
    <div className="term-stack">
      <div className="plan-layout grid min-w-0 gap-5 md:grid-cols-[.85fr_1.15fr]">
        <div className="min-w-0">
          <h3 className="mb-2">Assessments</h3>
          {!exams.length && <p>Add a quiz or exam in Tasks to start a plan.</p>}
          <div className="max-h-32 overflow-auto md:max-h-64">
            {exams.map((t) => (
              <label className="choice-row" key={t.id}>
                <input
                  type="checkbox"
                  checked={ids.includes(t.id)}
                  onChange={(e) => {
                    select(e.target.checked ? [...ids, t.id] : ids.filter((id) => id !== t.id))
                    edit({})
                  }}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{t.title}</span>
                  <span className="text-xs font-normal text-muted">
                    {courseOf(t)?.code} {moved(t).length ? ' · Date changed' : ''}
                  </span>
                </span>
                <span className="text-xs text-muted">{dateLabel(t.due)}</span>
              </label>
            ))}
          </div>
          <div className="plan-when mt-3 grid gap-3 border-t border-line pt-3">
            <label>
              Start
              <input type="datetime-local" value={start} onChange={(e) => when(e.target.value)} />
            </label>
            <label>
              Budget (min)
              <input
                aria-label="Budget in minutes"
                type="number"
                min={5}
                max={1440}
                value={budget}
                onChange={(e) => {
                  set(Math.min(1440, Math.max(0, +e.target.value)))
                  edit({})
                }}
              />
            </label>
            <details>
              <summary>
                <CalendarClock size={16} className="text-accent" />
                Available times
              </summary>
              <div className="flex flex-wrap gap-2">
                {!available.length && <p>No gaps between 7 am and 11 pm.</p>}
                {available.map((g) => (
                  <Button
                    variant="tinted"
                    size="sm"
                    key={g.start}
                    onClick={() => {
                      when(g.start)
                      set(Math.min(budget, g.minutes))
                      edit({})
                    }}
                  >
                    {g.start.slice(11)} · {g.minutes} min
                  </Button>
                ))}
              </div>
            </details>
          </div>
        </div>
        <div className="term-stack self-start">
          <section className="term-card bg-fill/50">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2">
                <Clock3 className="text-accent" size={18} />
                {used} / {budget} min
              </h3>
              <p aria-live="polite">{limit} min free</p>
            </div>
            <div className="my-3 flex h-2 overflow-hidden rounded-full bg-fill-strong">
              {plan.map(({ t, minutes }) => (
                <span
                  key={t.id}
                  className="bg-accent-fill transition-[width] duration-300"
                  style={{ width: (100 * minutes) / Math.max(1, budget, used) + '%', backgroundColor: courseOf(t)?.color }}
                />
              ))}
            </div>
            {!chosen.length && <p>Select a quiz or exam to preview study blocks.</p>}
            {plan.map(({ t, minutes, due, late }) => {
              const practice = t.study?.topics?.filter((x) => x.status === 'Needs practice').map((x) => x.name) ?? []
              const allReady = t.study?.topics?.length && t.study.topics.every((x) => x.status === 'Ready')
              return (
                <div key={t.id} className="view-in flex items-center gap-3 border-t border-line py-3">
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-medium text-accent">
                      {minutes && due
                        ? due.slice(11) + ' – ' + toLocalIso(new Date(+parseLocalIso(due) + minutes * 60000)).slice(11)
                        : 'Deferred'}
                    </span>
                    <h4 className="font-semibold break-words">{t.title}</h4>
                    <p>
                      {practice.length
                        ? 'Needs practice · ' + practice.join(', ')
                        : allReady
                          ? 'All topics ready'
                          : 'Due ' + dateLabel(t.due) + (t.estimate ? ' · ' + t.estimate + ' min estimated' : '')}
                    </p>
                    {!!moved(t).length && (
                      <p>
                        Replaces {dateLabel(moved(t)[0].due)} at {moved(t)[0].due?.slice(11)}
                      </p>
                    )}
                    {late && minutes > 0 && <span className="text-xs text-bad">After deadline</span>}
                  </div>
                  <label className="w-20 text-center">
                    Minutes
                    <input
                      aria-label={t.title + ' minutes'}
                      type="number"
                      min={0}
                      max={1440}
                      value={minutes}
                      onChange={(e) => edit({ ...custom, [t.id]: Math.min(1440, Math.max(0, +e.target.value)) })}
                    />
                  </label>
                </div>
              )
            })}
            {used > Math.min(budget, limit) && (
              <p role="alert" className="notice">
                Over by {used - Math.min(budget, limit)} min. Set a block to 0 to defer.
              </p>
            )}
            {plan.some((p) => p.minutes > 0 && p.minutes < 5) && <p role="alert">Choose at least 5 minutes or 0 to defer.</p>}
            {chosen.length > 1 && <p>Earlier deadlines, longer estimates and practice topics get more time.</p>}
          </section>
          {chosen.map((t) => {
            const topic = drafts[t.id] ?? ''
            const name = (value: string) => write({ ...drafts, [t.id]: value })
            const topics = t.study?.topics ?? []
            const components = grades.components.filter((g) => g.courseId === t.courseId)
            const target = grades.targets[t.courseId ?? ''] ?? 3
            const need = neededAverage(components, minPercentFor(target ?? 0, grades.scale))
            return (
              <fieldset className="term-card grid gap-3" key={t.id}>
                <legend className="px-1">{t.title} · Topics</legend>
                {target != null &&
                  components.reduce((s, c) => s + c.weight, 0) === 100 &&
                  components.filter((c) => c.score === null).length === 1 &&
                  components.some((c) => c.id === t.study?.grade && c.score === null) &&
                  need.status === 'needs' && (
                    <p>
                      For {target}, aim for at least {Math.ceil(need.average * 10) / 10}%.
                    </p>
                  )}
                {topics.map((x, i) => {
                  const change = (v: Partial<typeof x>) =>
                    save(
                      t,
                      topics.map((o, j) => (i === j ? { ...o, ...v } : o)),
                    )
                  return (
                    <div key={i} className="grid grid-cols-[1fr_auto] items-center gap-x-2">
                      <strong className="min-w-0 break-words">{x.name}</strong>
                      <IconButton
                        label={'Remove ' + x.name}
                        onClick={() =>
                          save(
                            t,
                            topics.filter((_, j) => j !== i),
                          )
                        }
                      >
                        <Trash2 size={15} />
                      </IconButton>
                      <div className="col-span-2 grid min-w-0 gap-2 sm:grid-cols-2">
                        <select
                          aria-label={'Confidence ' + x.name}
                          value={x.status}
                          onChange={(e) => change({ status: e.target.value as typeof x.status })}
                        >
                          {['Unreviewed', 'Needs practice', 'Ready'].map((v) => (
                            <option key={v}>{v}</option>
                          ))}
                        </select>
                        <select aria-label="Link note" value={x.note} onChange={(e) => change({ note: e.target.value })}>
                          <option value="">Link a course note</option>
                          {library
                            .filter((n) => n.id === x.note || (notes.includes(n) && n.courseId === t.courseId))
                            .map((n) => (
                              <option key={n.id} value={n.id}>
                                {n.title}
                              </option>
                            ))}
                        </select>
                      </div>
                      {x.note && (
                        <Button
                          className="justify-self-start"
                          size="sm"
                          variant="text"
                          onClick={() => read(material === x.note ? '' : x.note)}
                        >
                          <NotebookText size={15} />
                          {material === x.note ? 'Hide note' : 'Open note'}
                        </Button>
                      )}
                      {material && material === x.note && (
                        <p className="col-span-2 whitespace-pre-wrap">{library.find((n) => n.id === material)?.body}</p>
                      )}
                    </div>
                  )
                })}
                <div className="flex min-w-0 items-center gap-2">
                  <input
                    aria-label="Topic to review"
                    placeholder="Topic to review"
                    value={topic}
                    maxLength={300}
                    onChange={(e) => name(e.target.value)}
                  />
                  <Button
                    disabled={!topic.trim()}
                    onClick={() => {
                      save(t, [...topics, { name: topic, status: 'Unreviewed', note: '' }])
                      name('')
                    }}
                  >
                    <Plus size={15} />
                    Add topic
                  </Button>
                </div>
                {blocks(t).map((b) => (
                  <p key={b.id}>
                    {dateLabel(b.due)} {b.due?.slice(11)} · {b.estimate} min ·{' '}
                    {b.done
                      ? 'Completed'
                      : moved(t).includes(b)
                        ? b === moved(t)[0]
                          ? 'Will reschedule this block'
                          : 'Review next'
                        : 'Planned'}{' '}
                    {!b.done && (
                      <Button
                        variant="text"
                        size="sm"
                        onClick={() => {
                          close()
                          focus(b.title)
                        }}
                      >
                        <Play size={14} />
                        Focus Space
                      </Button>
                    )}
                  </p>
                ))}
              </fieldset>
            )
          })}
        </div>
      </div>
      <div className="term-footer">
        <Button variant="primary" size="lg" disabled={disabled} onClick={confirm}>
          <Check size={16} />
          Save plan
        </Button>
      </div>
    </div>
  )
}
