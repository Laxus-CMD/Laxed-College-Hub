import { Activity } from 'react'
import { useMediaQuery } from '@/lib/useMediaQuery'
import {
  ArrowRight,
  CalendarPlus,
  FileUp,
  BookOpen,
  Plus,
  ArrowLeft,
  Check,
  TriangleAlert,
  FileSearch,
  Trash2,
  ShieldCheck,
  CheckCircle2,
} from 'lucide-react'
import { SegmentedTabs } from '@/components/ui/Tabs'
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton'
import { useUiStore } from '@/store/useUiStore'
import { useRef } from 'react'
import SourcePage from './SourcePage'
import Replay from './Replay'
import { useEffect, useState } from 'react'
import { useScheduleStore, useGradeStore, useTaskStore } from '@/store/scoped'
import { useTerm } from '@/store/terms'
import { useSyncStore } from '@/sync/useSyncStore'
import { uid } from '@/lib/cn'
import { Button } from '@/components/ui/Button'
import { syllabus, type Syllabus } from '../../shared/workspace'
import { source, removeSource, sourceOwner, pruneSources, files } from './sources'
import { owner } from '@/store/terms'
import { blank, extract, model } from './extract'
import { prepare, commitSetup, teachingDate } from './apply'
import Planner from './Planner'

const steps = ['Grades', 'Weekly Plan', 'Assessments'] as const
function Entry({ expanded, children }: { expanded: boolean; children: React.ReactNode }) {
  const [initial] = useState(expanded)
  return <details open={initial}>{children}</details>
}
type Row = Syllabus['rows'][number]
export default function Setup({ close, courseId = '' }: { close: () => void; courseId?: string }) {
  const term = useTerm()
  const courses = useScheduleStore((s) => s.courses)
  const grades = useGradeStore((s) => s.components)
  const tasks = useTaskStore((s) => s.tasks)
  const account = useSyncStore((s) => s.accountId) ?? 'guest'
  const [target, assign] = useState(courseId || (term.past ? courses.find((c) => c.syllabus)?.id : '') || '')
  const [mode, choose] = useState<'setup' | 'plan'>('setup')
  const pendingFile = useRef<File | undefined>(undefined)
  const [removing, confirmRemoval] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const [sourceRow, highlight] = useState('')
  const [consent, accept] = useState('')
  const compact = useMediaQuery('(max-width:767px)')
  const view = useRef<HTMLDivElement>(null)
  function resetView() {
    requestAnimationFrame(() => {
      const root = view.current
      root?.focus({ preventScroll: true })
      root?.closest('[role=dialog]')?.scrollTo({ top: 0 })
    })
  }
  const [ai, enable] = useState(false)
  const [busy, wait] = useState(false)
  const [msg, say] = useState('')
  const [d, set] = useState<Syllabus>()
  const [url, show] = useState('')
  const [page, open] = useState(1)
  const [step, go] = useState(0)
  const [start, date] = useState(term.start)
  const [breaks, skip] = useState('')
  const [queue, enqueue] = useState<File[]>([])
  const [replaying, replayMode] = useState(false)

  const course = courses.find((c) => c.id === target)
  const saved = course?.syllabus
  const old = saved?.pendingFrom === undefined ? saved : (saved.pendingFrom ?? undefined)
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  async function review(file?: File, replay = false) {
    pendingFile.current = undefined
    confirmRemoval(false)
    replayMode(replay)
    wait(true)
    say('')
    show('')
    go(0)
    open(1)
    let key = uid('manual')
    let data = blank()
    try {
      if (file) {
        if (file.size > 30000000 || !(await file.slice(0, 5).text()).startsWith('%PDF-')) {
          say('Choose a PDF up to 30 MB.')
          return
        }
        key = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
          .map((x) => x.toString(16).padStart(2, '0'))
          .join('')
        pendingFile.current = file
        show(URL.createObjectURL(new Blob([file], { type: 'application/pdf' })))
        try {
          data = await extract(file, ai)
        } catch {
          if (ai) {
            data = await extract(file, false).catch(() => blank())
            say('AI unavailable. Verify local text extraction.')
          } else say('Extraction unavailable. Review the source and fill in the fields manually.')
        }
      } else if (replay && saved) {
        key = saved.file
        const pdf = await source(account + '/' + key)
        if (pdf) show(URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' })))
        else say('Source unavailable on this device. You can reattach the original PDF.')
      }
    } catch {
      say('Local PDF storage unavailable. Manual setup is still available.')
    } finally {
      wait(false)
    }
    const latest = useScheduleStore.getState().courses.filter((c) => (c.termId ?? 'first') === term.id)
    const match =
      latest.find((c) => c.syllabus?.file === key) ??
      (queue.includes(file!) ? undefined : course) ??
      latest.find((c) => c.code.toLowerCase() === data.code.toLowerCase())
    assign(match?.id ?? '')
    if (!data.rows.length && !replay && file) say('No entries detected. Enter the missing details manually or try on-device AI.')
    const proposed = prepare({ ...data, code: data.code || match?.code || '', name: data.name || match?.name || '' }, key)
    set(prepare(proposed, key, match?.syllabus))
    highlight('')
    accept('')
    resetView()
  }
  const picker = (
    <label>
      Assign to course
      <select
        disabled={busy}
        aria-label="Assign to course"
        value={target}
        onChange={(e) => {
          const id = e.target.value
          assign(id)
          if (d) set(prepare(d, d.file, courses.find((c) => c.id === id)?.syllabus))
        }}
      >
        <option value="">New course</option>
        {courses.map((c) => (
          <option key={c.id} value={c.id}>
            {c.code} · {c.name}
          </option>
        ))}
      </select>
    </label>
  )
  const tabs = (
    <SegmentedTabs
      label="Workspace"
      value={mode}
      onChange={choose}
      options={[
        { value: 'setup', label: term.past ? 'Syllabus Replay' : 'Syllabus' },
        { value: 'plan', label: 'Study plan' },
      ]}
    />
  )
  if (!d)
    return (
      <div ref={view} tabIndex={-1} className={mode === 'plan' ? 'term-stack' : 'term-stack setup-home'}>
        {!busy && tabs}
        <Activity mode={mode === 'plan' ? 'visible' : 'hidden'}>
          <Planner close={close} />
        </Activity>
        {mode === 'setup' && (
          <>
            {msg && (
              <p className="notice" role="status">
                {msg.startsWith('Applied') ? <CheckCircle2 size={18} className="text-good" /> : <TriangleAlert size={18} />}
                {msg}
              </p>
            )}
            {picker}
            {saved?.pendingFrom !== undefined && (
              <div className="notice">
                <span>Setup interrupted</span>
                <Button
                  onClick={() => {
                    set(saved)
                    go(0)
                    resetView()
                  }}
                >
                  Resume setup
                </Button>
              </div>
            )}
            <div
              className="grid justify-items-center gap-3 rounded-2xl border border-dashed border-line-strong bg-fill/50 px-4 py-6 text-center transition-colors hover:border-accent"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                if (busy) return
                const files = Array.from(e.dataTransfer.files)
                if (files.length) {
                  enqueue(files.slice(1))
                  void review(files[0])
                }
              }}
            >
              <span className="grid size-12 place-items-center rounded-2xl bg-accent/10 text-accent">
                <FileUp size={24} strokeWidth={1.7} />
              </span>
              <input
                hidden
                ref={fileInput}
                aria-label="Upload syllabus"
                type="file"
                accept=".pdf"
                multiple
                disabled={busy}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length) {
                    enqueue(files.slice(1))
                    void review(files[0])
                  }
                  e.target.value = ''
                }}
              />
              <div className="flex flex-wrap justify-center gap-2">
                {saved && (
                  <Button
                    variant={term.past ? 'primary' : 'ghost'}
                    pending={busy && replaying}
                    disabled={busy}
                    onClick={() => void review(undefined, true)}
                  >
                    <BookOpen size={16} />
                    Open replay
                  </Button>
                )}
                <Button
                  variant={saved && term.past ? 'ghost' : 'primary'}
                  size="lg"
                  disabled={busy}
                  pending={busy && !replaying}
                  onClick={() => fileInput.current?.click()}
                >
                  Upload syllabus
                </Button>
              </div>
              <p>One or more PDFs · 30 MB each</p>
              <LoadingRegion
                loading={busy}
                label="Reading syllabus"
                skeleton={
                  <div className="grid gap-2">
                    <Skeleton className="h-3 w-48 rounded" />
                    <Skeleton className="h-3 w-32 rounded" />
                  </div>
                }
              >
                <Button size="sm" variant="text" onClick={() => void review()}>
                  Set up manually
                </Button>
              </LoadingRegion>
            </div>
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 shrink-0 text-accent" size={17} />
              <div>
                <p>PDFs stay on this device, outside backups. Approved fields and excerpts sync with your account.</p>
                {model ? (
                  <label className="choice-row">
                    <input type="checkbox" disabled={busy} checked={ai} onChange={(e) => enable(e.target.checked)} />
                    On-device AI for scans · may download a model
                  </label>
                ) : (
                  <p>Local text only · AI unavailable</p>
                )}
              </div>
            </div>
            <Button
              disabled={busy}
              onClick={() => {
                close()
                useUiStore.getState().openDialog({ type: 'ics' })
              }}
            >
              <CalendarPlus size={16} />
              Import Canvas calendar
            </Button>
          </>
        )}
      </div>
    )
  const patch = (x: Partial<Syllabus>) => set({ ...d, ...x })
  const row = (key: string, x: Partial<Row>) => patch({ rows: d.rows.map((r) => (r.key === key ? { ...r, ...x } : r)) })
  const total = d.rows.reduce((n, r) => n + Number(r.weight), 0)
  const kind = steps[step]
  const valid =
    syllabus.safeParse(d).success &&
    d.name.trim() &&
    d.code.trim() &&
    d.code.length <= 100 &&
    d.name.length <= 300 &&
    d.rows.every(
      (r) =>
        r.name.trim() &&
        r.name.length <= 300 &&
        +r.weight >= 0 &&
        +r.weight <= 100 &&
        (!r.date ||
          (/^\d{4}-\d\d-\d\d$/.test(r.date) &&
            Number.isFinite(Date.parse(r.date)) &&
            new Date(r.date).toISOString().slice(0, 10) === r.date)),
    ) &&
    new Set(d.rows.map((r) => r.key)).size === d.rows.length
  const warnings: string[] = []
  const changes: string[] = []
  for (const k of ['name', 'code', 'section', 'term', 'rules'] as const)
    if (old && old[k] !== d[k]) changes.push(k + ' · ' + old[k] + ' -> ' + d[k])
  if (old && course) {
    for (const k of ['code', 'name'] as const)
      if (d[k] !== old[k] && course[k] !== old[k] && course[k] !== d[k]) warnings.push(k + ' is currently ' + course[k])
    for (const omitted of old.rows.filter((o) => !d.rows.some((r) => r.key === o.key)))
      changes.push('Omit ' + omitted.name + ' from outline')
  }
  for (const r of d.rows) {
    const p = old?.rows.find((o) => o.key === r.key)
    if (!p) {
      if (old) changes.push('Add ' + r.name)
      continue
    }
    const g = grades.find((g) => g.id === (r.gradeId ?? 'g' + r.key))
    const t = tasks.find((t) => t.id === (r.taskId ?? 't' + r.key) && t.courseId === target)
    for (const k of ['name', 'weight', 'week', 'date', 'coverage'] as const) {
      if (p[k] === r[k]) continue
      changes.push(p.name + ' · ' + k + ' ' + p[k] + ' -> ' + r[k])
      if (k === 'name' && t && t.title !== p.name && t.title !== r.name) warnings.push(p.name + ' task is currently ' + t.title)
      const live = k === 'weight' ? g?.weight : k === 'date' ? t?.due : k === 'name' ? g?.name : undefined
      if (live != null && String(live) !== p[k] && String(live) !== r[k]) warnings.push(p.name + ' · ' + k + ' is currently ' + live)
    }
  }
  const finish = async () => {
    if (busy || term.id !== owner() || account !== sourceOwner()) return
    if (target && !course) {
      say('This course was removed. Choose another course.')
      return
    }
    if (!target && courses.some((c) => c.syllabus?.file === d.file)) {
      say('This PDF is already attached. Choose the existing course to review it.')
      return
    }
    const before = useScheduleStore.getState().courses
    const courseId = target || uid('c')
    if (!commitSetup(courseId, d)) {
      assign(courseId)
      say('Setup paused. Retry the device save, then apply again.')
      return
    }
    const file = pendingFile.current
    pendingFile.current = undefined
    wait(true)
    try {
      if (file) await source(account + '/' + d.file, file)
      await pruneSources(account, before, useScheduleStore.getState().courses)
    } catch {
      say('Setup applied. Check the local PDF in Replay.')
      set(undefined)
      show('')
      enqueue([])
      return
    } finally {
      wait(false)
    }
    set(undefined)
    show('')
    say('Applied ' + d.code)
    resetView()
    if (queue.length) {
      enqueue(queue.slice(1))
      assign('')
      void review(queue[0])
    }
  }
  const missing = d.rows.filter((r) => r.kind === 'Assessments' && !r.date).length
  const conflicts = JSON.stringify(warnings)
  const back = () => {
    set(undefined)
    show('')
    pendingFile.current = undefined
    enqueue([])
    say('')
    resetView()
  }
  const changeStep = (i: number) => {
    highlight('')
    go(i)
    resetView()
  }
  return (
    <div ref={view} tabIndex={-1} className="term-stack">
      {(msg || queue.length > 0) && (
        <p className="notice" role="status">
          {msg} {queue.length ? queue.length + ' more PDFs' : ''}
        </p>
      )}
      <div className={url ? 'review-grid grid min-w-0 gap-6 md:grid-cols-[.9fr_1.1fr]' : ''}>
        {url && (!compact || replaying) && (
          <div className="min-w-0 self-start md:sticky md:top-0">
            <SourcePage url={url} page={page} open={open} />
          </div>
        )}
        <div className="term-stack">
          {replaying && course ? (
            <>
              <div className="flex justify-between">
                <Button variant="subtle" onClick={back}>
                  <ArrowLeft size={15} />
                  Back
                </Button>
                <Button
                  onClick={() => {
                    replayMode(false)
                    resetView()
                  }}
                >
                  Edit setup
                </Button>
              </div>
              {url && (
                <div className="flex items-center gap-2 flex-wrap">
                  {removing && (
                    <>
                      <span className="text-sm">Remove this PDF from this device?</span>
                      <Button variant="subtle" onClick={() => confirmRemoval(false)}>
                        Cancel
                      </Button>
                    </>
                  )}
                  <Button
                    variant="subtle"
                    pending={busy}
                    disabled={busy}
                    onClick={async () => {
                      if (files(useScheduleStore.getState().courses.filter((c) => c.id !== target)).has(d.file)) {
                        say('Another course uses this PDF. Remove that link first.')
                        return
                      }
                      if (!removing) {
                        confirmRemoval(true)
                        return
                      }
                      wait(true)
                      try {
                        await removeSource(account, d.file)
                        show('')
                        say('Local PDF removed.')
                      } catch {
                        say('Could not remove the local PDF.')
                      } finally {
                        wait(false)
                      }
                    }}
                  >
                    <Trash2 size={15} />
                    {removing ? 'Confirm removal' : 'Remove PDF'}
                  </Button>
                </div>
              )}
              <Replay course={course} />
            </>
          ) : (
            <>
              {total !== 100 || missing ? (
                <p role="alert" className="notice">
                  <TriangleAlert className="shrink-0 text-warn" size={18} />
                  {[
                    total !== 100 ? 'Weights total ' + total + '%' : '',
                    missing ? missing + (missing === 1 ? ' date' : ' dates') + ' to review' : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : (
                <p className="flex items-center gap-2">
                  <CheckCircle2 className="text-good" size={16} />
                  Weights total 100%
                </p>
              )}
              {old && (
                <details className="rounded-xl bg-fill px-3">
                  <summary>{changes.length ? changes.length + ' changes' : 'No changes'}</summary>
                  {changes.map((x, i) => (
                    <p key={i}>{x}</p>
                  ))}
                  <p className="pb-3">Omitted entries stay in Grades and Tasks.</p>
                </details>
              )}
              {warnings.length > 0 && (
                <div className="notice" role="alert">
                  <label>
                    <strong>Manual edits</strong>
                    {warnings.map((w, i) => (
                      <p key={i}>{w}</p>
                    ))}
                    <span className="choice-row">
                      <input type="checkbox" checked={consent === conflicts} onChange={(e) => accept(e.target.checked ? conflicts : '')} />
                      Replace these values
                    </span>
                  </label>
                </div>
              )}
              <SegmentedTabs
                label="Review setup"
                options={steps.map((value) => ({ value, label: value }))}
                value={kind}
                onChange={(v) => {
                  highlight('')
                  go(steps.indexOf(v))
                }}
              />
              {step === 0 && picker}
              {d.rules && <p className="notice">Reference only · simulator uses weighted scores and the term scale.</p>}
              {step === 0 && (
                <>
                  {(['code', 'name', 'section', 'term', 'rules'] as const).map((k) => (
                    <label key={k}>
                      {k === 'rules'
                        ? 'Scale, passing threshold and rules'
                        : k === 'term'
                          ? 'Stated term'
                          : k === 'name'
                            ? 'Course title'
                            : k === 'code'
                              ? 'Course code'
                              : 'Section'}
                      {k === 'rules' ? (
                        <textarea rows={2} value={d[k]} onChange={(e) => patch({ [k]: e.target.value })} />
                      ) : (
                        <input value={d[k]} onChange={(e) => patch({ [k]: e.target.value })} />
                      )}
                    </label>
                  ))}
                </>
              )}
              {step > 0 && (
                <details className="rounded-xl bg-fill px-3">
                  <summary>Teaching weeks & breaks</summary>
                  <div className="grid gap-2 pb-3 sm:grid-cols-2">
                    <label>
                      Week 1 starts
                      <input type="date" value={start} onChange={(e) => date(e.target.value)} />
                    </label>
                    <label>
                      Break weeks
                      <input placeholder="4, 8" value={breaks} onChange={(e) => skip(e.target.value)} />
                    </label>
                  </div>
                </details>
              )}
              {d.rows
                .filter((r) => r.kind === kind)
                .map((r) => {
                  const estimate = teachingDate(start, r.week, breaks)
                  return (
                    <div className="term-card review-entry" key={r.key}>
                      <Entry expanded={!r.name || (kind === 'Assessments' && !r.date)}>
                        <summary>
                          <span className="min-w-0 flex-1 break-words font-semibold">
                            {r.name || 'New entry'}
                            <span className="block text-xs font-normal text-muted">
                              {r.date
                                ? new Date(r.date + 'T00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                                : r.week
                                  ? 'Week ' + r.week
                                  : kind === 'Assessments'
                                    ? 'Date needed'
                                    : ''}
                              {r.coverage ? ' · ' + r.coverage : ''}
                            </span>
                          </span>
                          {r.weight && <span className="text-accent">{r.weight}%</span>}
                        </summary>
                        <div className="entry-fields grid min-w-0 grid-cols-2 gap-3 pt-2">
                          {old && (
                            <label>
                              Updates
                              <select
                                value={old.rows.some((o) => o.key === r.key) ? r.key : ''}
                                onChange={(e) => {
                                  const linked = old.rows.find((o) => o.key === e.target.value)
                                  row(r.key, { key: linked?.key ?? uid('r'), gradeId: linked?.gradeId, taskId: linked?.taskId })
                                }}
                              >
                                <option value="">New entry</option>
                                {old.rows
                                  .filter((o) => o.kind === kind && !d.rows.some((x) => x.key === o.key && x !== r))
                                  .map((o) => (
                                    <option key={o.key} value={o.key}>
                                      {o.name}
                                    </option>
                                  ))}
                              </select>
                            </label>
                          )}
                          <label>
                            Title
                            <input value={r.name} onChange={(e) => row(r.key, { name: e.target.value })} />
                          </label>
                          {d.rows.some((o) => o.key !== r.key && o.name === r.name) && (
                            <p>Repeated title · check for conflicting values.</p>
                          )}
                          {kind !== 'Weekly Plan' && (
                            <label>
                              Weight %<input type="number" value={r.weight} onChange={(e) => row(r.key, { weight: e.target.value })} />
                            </label>
                          )}
                          {step > 0 && (
                            <>
                              <label>
                                Teaching week
                                <input type="number" value={r.week} onChange={(e) => row(r.key, { week: e.target.value })} />
                              </label>
                              <label>
                                Confirmed date
                                <input type="date" value={r.date} onChange={(e) => row(r.key, { date: e.target.value })} />
                              </label>
                              {estimate && <Button onClick={() => row(r.key, { date: estimate })}>Use estimated {estimate}</Button>}
                              <label>
                                Coverage or readings
                                <textarea value={r.coverage} onChange={(e) => row(r.key, { coverage: e.target.value })} />
                              </label>
                              {step === 2 && !r.coverage && (
                                <Button
                                  onClick={() =>
                                    row(r.key, {
                                      coverage: d.rows
                                        .filter((o) => o.kind === 'Weekly Plan' && +o.week <= +r.week)
                                        .map((o) => o.name)
                                        .join(', '),
                                    })
                                  }
                                >
                                  Suggest coverage
                                </Button>
                              )}
                            </>
                          )}
                          <Button
                            size="sm"
                            variant="subtle"
                            className="justify-self-start"
                            onClick={() => patch({ rows: d.rows.filter((o) => o !== r) })}
                          >
                            <Trash2 size={14} />
                            Omit entry
                          </Button>
                        </div>
                      </Entry>
                      {r.excerpt && (
                        <>
                          <Button
                            variant="text"
                            size="sm"
                            className="-ml-3"
                            aria-expanded={sourceRow === r.key}
                            onClick={() => {
                              open(r.page)
                              highlight(sourceRow === r.key ? '' : r.key)
                            }}
                          >
                            <FileSearch size={14} />
                            View source · p. {r.page}
                          </Button>
                          {sourceRow === r.key && compact && url && <SourcePage url={url} page={page} open={open} />}
                          {sourceRow === r.key && (
                            <p className="view-in rounded-lg bg-fill p-3">
                              {r.excerpt}
                              {url && !compact && (
                                <a target="_blank" rel="noreferrer" href={url + '#page=' + r.page} className="ml-2 text-accent">
                                  Open PDF
                                </a>
                              )}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  )
                })}
              <Button
                onClick={() =>
                  patch({
                    rows: [...d.rows, { kind, name: '', weight: '', week: '', date: '', coverage: '', page, excerpt: '', key: uid('r') }],
                  })
                }
              >
                <Plus size={15} /> Add entry
              </Button>
              {!valid && <p>Check course details, titles, dates and weights.</p>}
              <div className="term-footer">
                <Button variant="subtle" onClick={() => (step ? changeStep(step - 1) : back())}>
                  <ArrowLeft size={15} />
                  Back
                </Button>
                {step < 2 ? (
                  <Button variant="primary" size="lg" onClick={() => changeStep(step + 1)}>
                    {steps[step + 1]}
                    <ArrowRight size={16} />
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    variant="primary"
                    pending={busy}
                    disabled={busy || !valid || (!!warnings.length && consent !== conflicts)}
                    onClick={finish}
                  >
                    <Check size={16} />
                    Apply setup
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
