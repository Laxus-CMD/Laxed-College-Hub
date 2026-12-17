import { unfinishedGroups, moveWork } from './rollover'
import { useUiStore } from '@/store/useUiStore'
import { lazy, Suspense, useState } from 'react'
import { Skeleton } from '@/components/ui/Skeleton'
import { CalendarDays, ChevronDown, Plus, BookOpen, ArchiveRestore, ArrowRight, Check } from 'lucide-react'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { useSettingsStore } from '@/store/useSettingsStore'
import { useTaskStore } from '@/store/useTaskStore'
import { useGradeStore } from '@/store/scoped'

import { switchTerm } from '@/store/courseTerm'
import { initial, useTerm } from '@/store/terms'
import { readPrefs } from '@/features/calendar/useCalendarPrefs'
import { DEFAULT_SCALE } from '@/features/grades/gradeMath'
import { useCanStore } from '@/sync/useSyncStore'
import { uid } from '@/lib/cn'
import './terms.css'
const Setup = lazy(() => import('./Setup'))
export function TermBar() {
  const term = useTerm()
  const w = useSettingsStore((s) => s.workspace) ?? initial
  const [panel, set] = useState('')
  const [name, rename] = useState('')
  const [start, date] = useState('')
  const [carry, preset] = useState('both')
  const [duplicate, warn] = useState(false)
  const [moves, move] = useState<string[]>([])
  const tasks = useTaskStore((s) => s.tasks)
  const current = useGradeStore((s) => s.scale)
  const scale = carry === 'both' || carry === 'grades' ? current : DEFAULT_SCALE
  const calendar =
    carry === 'both' || carry === 'calendar'
      ? (term.calendar ?? readPrefs())
      : { view: 'week' as const, completed: true, hidden: [], weekends: null }
  const canSetUp = useCanStore('syllabus')
  if (!useCanStore('workspace')) return null
  const close = () => {
    set('')
    move([])
    warn(false)
  }
  const active = w.active === term.id
  const openPanel = (next: string) => {
    const ui = useUiStore.getState()
    if (!ui.toast?.undo) ui.hideToast()
    set(next)
  }
  return (
    <div className="term-bar mb-5 flex flex-wrap items-center gap-2 text-sm">
      <div className="term-picker relative flex min-w-0 items-center gap-2 rounded-full border border-line bg-surface px-3 py-2 shadow-sm transition-colors hover:bg-fill">
        <CalendarDays size={16} className="shrink-0 text-accent" />
        <span className="max-w-32 truncate font-semibold">{term.name}</span>
        <span className="text-xs text-muted">{active ? 'Active' : term.past ? 'Past' : 'Upcoming'}</span>
        <ChevronDown size={14} className="text-muted" />
        <select
          aria-label="Browse term"
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={term.id}
          onChange={(e) => switchTerm(e.target.value)}
        >
          {w.terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} · {t.id === w.active ? 'Active' : t.past ? 'Past' : 'Upcoming'}
            </option>
          ))}
        </select>
      </div>
      <Button
        variant="subtle"
        size="sm"
        onClick={() => {
          rename('Term ' + (w.terms.length + 1))
          date('')
          openPanel('New term')
        }}
      >
        <Plus size={15} /> New term
      </Button>
      {canSetUp && (
        <Button size="sm" variant="tinted" className="sm:ml-auto" onClick={() => openPanel('Course setup')}>
          {term.past ? <ArchiveRestore size={15} /> : <BookOpen size={15} />}
          {term.past ? 'Syllabus Replay' : 'Syllabi & plans'}
        </Button>
      )}
      {!active && !term.past && (
        <Button variant="text" size="sm" onClick={() => openPanel('Activate ' + term.name)}>
          Activate term <ArrowRight size={14} />
        </Button>
      )}
      {panel && (
        <Dialog wide={panel === 'Course setup' ? 'document' : false} title={panel === 'Course setup' ? term.name : panel} onClose={close}>
          <div className="term-tools">
            {panel === 'New term' ? (
              <>
                <label>
                  Term name
                  <input value={name} maxLength={60} onChange={(e) => rename(e.target.value)} />
                </label>
                <label>
                  First teaching day
                  <input type="date" value={start} onChange={(e) => date(e.target.value)} />
                </label>
                <label>
                  Preset
                  <select value={carry} onChange={(e) => preset(e.target.value)}>
                    <option value="both">Copy {term.name} settings</option>
                    <option value="grades">Grade scale only</option>
                    <option value="calendar">Calendar only</option>
                    <option value="none">College Hub defaults</option>
                  </select>
                </label>
                <div className="rounded-2xl bg-fill p-4 text-[13px]">
                  <div className="flex items-center gap-2">
                    <CalendarDays size={16} className="text-accent" />
                    <strong className="capitalize">{calendar.view} view</strong>
                    <span className="ml-auto text-muted">
                      Weekends {calendar.weekends == null ? 'auto' : calendar.weekends ? 'on' : 'off'}
                    </span>
                  </div>
                  <p className="my-2">
                    {calendar.completed ? 'Show' : 'Hide'} completed{calendar.hidden.length ? ' · Hide ' + calendar.hidden.join(', ') : ''}
                  </p>
                  <div className="flex flex-wrap gap-2 border-t border-line pt-3" aria-label="Grade thresholds">
                    {scale.map((r) => (
                      <div key={r.grade} className="grow text-center tabular-nums">
                        <strong>{r.grade.toFixed(1)}</strong>
                        <p>{r.min}%</p>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="term-footer">
                  <Button
                    size="lg"
                    variant="primary"
                    disabled={!name.trim() || w.terms.length >= 100 || w.terms.some((t) => t.name === name.trim())}
                    onClick={() => {
                      const id = uid('term')
                      useSettingsStore.setState({
                        workspace: {
                          ...w,
                          terms: [...w.terms, { id, name: name.trim(), start, past: false, scale: [...scale], calendar }],
                        },
                      })
                      switchTerm(id)
                      close()
                    }}
                  >
                    Create term <ArrowRight size={16} />
                  </Button>
                </div>
              </>
            ) : panel === 'Course setup' ? (
              <>
                <Suspense fallback={<Skeleton className="h-64 rounded-2xl" />}>
                  <Setup close={close} />
                </Suspense>
              </>
            ) : (
              <>
                <p>
                  {w.terms.find((t) => t.id === w.active)?.name} closes. Reminders switch to {term.name}. Selected assessments move with
                  open study blocks. Courses, grades and completed work stay here. Blocks without an open assessment move as standalone
                  tasks.
                </p>
                {unfinishedGroups(tasks, w.active).map(({ task: t, blocks }) => (
                  <label className="choice-row" key={t.id}>
                    <input
                      type="checkbox"
                      checked={moves.includes(t.id)}
                      onChange={(e) => {
                        warn(false)
                        move(e.target.checked ? [...moves, t.id] : moves.filter((i) => i !== t.id))
                      }}
                    />{' '}
                    {t.title}
                    {blocks.length > 0 && (
                      <span className="text-xs text-muted">
                        + {blocks.length} study {blocks.length === 1 ? 'block' : 'blocks'}
                      </span>
                    )}
                  </label>
                ))}
                {duplicate && (
                  <p role="alert" className="notice">
                    Canvas event already in this term. Deselect its duplicate.
                  </p>
                )}
                <div className="term-footer">
                  <Button
                    size="lg"
                    variant="primary"
                    onClick={() => {
                      const updated = moveWork(tasks, w.active, term.id, moves)
                      // Only a task being moved can clash. Tasks that stay where they are never block activation.
                      // moveWork returns the same object for those, and a new one for a moved task or its study blocks.
                      const stays = new Set(tasks)
                      const seen = new Set(updated.filter((t) => stays.has(t)).map((t) => t.externalId))
                      for (const t of updated) {
                        if (!t.externalId || stays.has(t)) continue
                        if (seen.has(t.externalId)) {
                          warn(true)
                          return
                        }
                        seen.add(t.externalId)
                      }
                      // An Undo from before would put every task back in the term that is closing.
                      useUiStore.getState().hideToast()
                      useTaskStore.setState({ tasks: updated })
                      useSettingsStore.setState({
                        workspace: { active: term.id, terms: w.terms.map((t) => (t.id === w.active ? { ...t, past: true } : t)) },
                      })
                      close()
                    }}
                  >
                    <Check size={16} />
                    Activate term {moves.length ? ' · Move ' + moves.length : ''}
                  </Button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}
