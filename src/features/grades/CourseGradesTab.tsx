import { AlertCircle, ChevronDown, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/Button'
import { Dot } from '@/components/ui/Chip'
import { Input } from '@/components/ui/Field'
import { signed, trim } from '@/features/grades/format'
import { GoalPicker, GradeTrack, type Goal } from '@/features/grades/GradeTrack'
import { DEFAULT_TOTAL, GRADE_POINTS, minPercentFor, neededAverage, percentToGrade, projectFinal, scorePercent, summarize, totalProblem } from '@/features/grades/gradeMath'
import { Reveal, Rolling, ScoreRing } from '@/features/grades/parts'
import { ScaleEditor } from '@/features/grades/ScaleEditor'
import { useCourseGrades } from '@/features/grades/useCourseGrades'
import { cn } from '@/lib/cn'
import { deleteComponent, restoreComponent, type RemovedComponent } from '@/store/actions'
import { useGradeStore, useScheduleStore, useTaskStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'
import type { GradeComponent } from '@/types'

const TARGETS = GRADE_POINTS.filter((g) => g > 0)

type Field = 'weight' | 'score' | 'total'

/** Blank is null. Anything that is not a number is NaN, so it can be explained instead of dropped. */
function read(text: string): number | null {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}

/** What is wrong with what the student typed, if anything. */
function problem(field: Field, text: string): string | null {
  const n = read(text)
  if (Number.isNaN(n)) return 'Enter a number.'
  if (n === null) return null
  if (field === 'total') return totalProblem(n)
  if (n < 0) return field === 'weight' ? 'Weight cannot be negative.' : 'Points earned cannot be negative.'
  return null
}

const shown = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

/** A labeled number box. The label stays visible at every width. */
function NumberField({
  id,
  label,
  name,
  text,
  error,
  placeholder,
  suffix,
  describedBy,
  onText,
  onDone,
}: {
  id: string
  label: string
  /** Which component this belongs to, for screen readers. */
  name: string
  text: string
  error: string | null
  placeholder?: string
  suffix?: ReactNode
  describedBy: string
  onText: (text: string) => void
  onDone: () => void
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1 sm:w-[6.5rem] sm:flex-none">
      <label htmlFor={id} className="truncate text-xs font-medium text-muted">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          aria-label={`${label} for ${name}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error ${describedBy}` : describedBy}
          placeholder={placeholder}
          className={cn(
            'h-11 w-full bg-surface text-right text-[15px] font-medium tabular-nums aria-invalid:border-bad aria-invalid:focus:border-bad aria-invalid:focus:ring-bad/15',
            suffix ? 'pr-7' : undefined,
          )}
          value={text}
          onChange={(e) => onText(e.target.value)}
          onBlur={onDone}
        />
        {suffix ? <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted">{suffix}</span> : null}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-xs leading-snug text-bad">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function CourseGradesTab({ picked, onPick }: { picked: string; onPick: (courseId: string) => void }) {
  const tasks = useTaskStore((s) => s.tasks)
  const grades = useCourseGrades()
  const courses = useScheduleStore((s) => s.courses)
  const allComponents = useGradeStore((s) => s.components)
  const scale = useGradeStore((s) => s.scale)
  const targets = useGradeStore((s) => s.targets)
  const addComponent = useGradeStore((s) => s.addComponent)
  const updateComponent = useGradeStore((s) => s.updateComponent)
  const setTarget = useGradeStore((s) => s.setTarget)

  const [whatIf, setWhatIf] = useState<Record<string, number>>({})
  /** What the student is typing, by "componentId:field". Lets a box be blank or wrong while they edit. */
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  /** The component just removed, shown in its place with Undo until the next removal or course. */
  const [removed, setRemoved] = useState<(RemovedComponent & { at: number }) | null>(null)
  /** The one component being edited. The rest show their results. */
  const [open, setOpen] = useState<string | null>(null)
  const undoRef = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<string | null>(null)
  const focusName = useRef<string | null>(null)
  const course = courses.find((c) => c.id === picked) ?? courses[0]

  // Keyboard focus follows the action: to Undo after a removal, back to the row after Undo,
  // and into the name of a component that was just added.
  useEffect(() => {
    if (removed) undoRef.current?.focus()
    else if (returnTo.current) {
      document.getElementById(`toggle-${returnTo.current}`)?.focus()
      returnTo.current = null
    }
  }, [removed])
  useEffect(() => {
    if (open && focusName.current === open) {
      document.getElementById(`name-${open}`)?.focus()
      focusName.current = null
    }
  }, [open])

  const components = useMemo(() => allComponents.filter((c) => c.courseId === course?.id), [allComponents, course?.id])

  const draftOf = (c: GradeComponent, field: Field): string | undefined => drafts[`${c.id}:${field}`]
  const textOf = (c: GradeComponent, field: Field): string =>
    draftOf(c, field) ?? shown(field === 'weight' ? c.weight : field === 'score' ? c.score : c.totalScore)
  const errorOf = (c: GradeComponent, field: Field): string | null => {
    const draft = draftOf(c, field)
    return draft === undefined ? (field === 'total' ? totalProblem(c.totalScore) : null) : problem(field, draft)
  }
  const hasError = (c: GradeComponent) => (['weight', 'score', 'total'] as const).some((f) => errorOf(c, f))

  // A component with a mistake in it is left out of every calculation: it is neither graded nor
  // remaining work, and gets no what-if. Components that are simply not graded yet still count.
  const held = components.filter(hasError)
  const usable = components.filter((c) => !hasError(c))
  const heldNames = held.map((c) => c.name.trim() || 'a component').join(', ')
  const summary = summarize(usable)
  /** Weight as entered, for the "adds up to 100%" check. A box being fixed does not change it. */
  const enteredWeight = summarize(components).totalWeight
  const target = (course && targets[course.id]) ?? 3
  const need = neededAverage(usable, minPercentFor(target, scale))
  const grade = summary.average === null ? null : percentToGrade(summary.average, scale)
  const ungraded = usable.filter((c) => scorePercent(c) === null)
  const projected = projectFinal(usable, whatIf)
  const baseline = projectFinal(usable)
  const touched = ungraded.some((c) => whatIf[c.id] !== undefined)

  if (!course) return null
  const weightOff = Math.abs(enteredWeight - 100) > 0.05
  const graded = usable.length - ungraded.length

  const remove = (c: GradeComponent) => {
    const at = components.findIndex((x) => x.id === c.id)
    const r = deleteComponent(c.id)
    if (r) setRemoved({ ...r, at })
    setOpen(null)
  }
  const undo = () => {
    if (!removed) return
    restoreComponent(removed)
    returnTo.current = removed.component.id
    setRemoved(null)
  }
  const add = () => {
    const id = addComponent(course.id)
    focusName.current = id
    setRemoved(null)
    setOpen(id)
  }

  const edit = (c: GradeComponent, field: Field, text: string) => {
    setDrafts((d) => ({ ...d, [`${c.id}:${field}`]: text }))
    if (problem(field, text)) return
    const n = read(text)
    if (field === 'weight') updateComponent(c.id, { weight: n ?? 0 })
    else if (field === 'score') updateComponent(c.id, { score: n })
    else updateComponent(c.id, { totalScore: n })
  }
  /** Leaving a box tidies it, unless it still needs fixing. */
  const done = (c: GradeComponent, field: Field) => {
    const key = `${c.id}:${field}`
    if (drafts[key] !== undefined && !problem(field, drafts[key]!)) {
      setDrafts(({ [key]: _gone, ...rest }) => rest)
    }
  }
  /** Closing puts the keyboard back on the row. */
  const close = (c: GradeComponent) => {
    setOpen(null)
    document.getElementById(`toggle-${c.id}`)?.focus()
  }
  const closeOnEscape = (c: GradeComponent) => (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return
    e.stopPropagation()
    close(c)
  }

  // The track: everything as a percent of all the weight entered, like the final grade itself.
  const whole = summary.totalWeight
  const goals: Goal[] = TARGETS.map((g) => {
    const min = minPercentFor(g, scale)
    const n = neededAverage(usable, min)
    const won = n.status === 'locked' || (n.status === 'complete' && n.finalPercent >= min)
    // Nothing is settled while a mistake keeps a component out of the sums.
    return { grade: g, min, state: held.length ? 'open' : won ? 'safe' : n.status === 'impossible' || n.status === 'complete' ? 'gone' : 'open' }
  })

  return (
    <>
      <div className="no-bar -mx-1 mb-5 flex gap-1.5 overflow-x-auto p-1 sm:flex-wrap" role="group" aria-label="Course">
        {grades.map(({ course: c, auto }) => {
          // The one open follows what is being typed, like the figure below it.
          const g = c.id === course.id ? grade : auto
          return (

          <button
            key={c.id}
            id={`course-${c.id}`}
            type="button"
            aria-pressed={c.id === course.id}
            ref={c.id === course.id ? intoView : undefined}
            onClick={() => {
              onPick(c.id)
              setWhatIf({})
              setRemoved(null)
              setOpen(null)
            }}
            className={cn(
              'motion-press flex h-11 shrink-0 cursor-pointer items-center gap-2.5 rounded-full border px-4 text-sm font-medium transition-[background-color,border-color,color,box-shadow,transform] duration-200 active:scale-[0.97]',
              c.id === course.id ? 'border-line bg-surface text-ink shadow-thumb' : 'border-transparent text-muted hover:bg-fill hover:text-ink',
            )}
          >
            <Dot color={c.color} />
            {c.code}
            <span className="text-muted tabular-nums">{g === null ? '–' : g.toFixed(1)}</span>
          </button>
          )
        })}
      </div>

      {/* Standing: where the student is now, what is still open, and what the grade they want takes. */}
      <section aria-label="Current grade" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-7 lg:grid-cols-2">
          <div>
            <p className="text-[13px] text-muted">Current standing</p>
            {summary.average === null ? (
              <>
                <div className="mt-1 text-[64px] leading-none font-light tracking-[-0.045em] text-faint max-sm:text-[56px]">--</div>
                <p className="mt-3 text-[13px] text-muted">Enter points earned to see your standing.</p>
              </>
            ) : (
              <>
                <div className="mt-1 flex items-baseline gap-4">
                  <Rolling value={summary.average} digits={1} suffix="%" className="text-[64px] leading-none font-light tracking-[-0.045em] max-sm:text-[56px]" />
                  {grade !== null ? <span className="text-[28px] leading-none font-semibold tracking-[-0.02em] text-accent tabular-nums">{grade.toFixed(1)}</span> : null}
                </div>
                <p className="mt-3 flex items-center gap-2 text-[13px] text-muted">
                  {/* The same mark as on the track below. */}
                  <i className="size-3.5 shrink-0 rounded-full border-[3.5px] border-accent-fill bg-surface" aria-hidden="true" />
                  Average so far, {graded} of {usable.length} graded
                </p>
              </>
            )}
            {held.length ? <p className="mt-1 text-[13px] text-warn">Leaves out {heldNames} until the box marked in red is fixed.</p> : null}
          </div>

          <div>
            <GoalPicker goals={goals} value={target} onChange={(g) => setTarget(course.id, g)} />
            <div className="mt-3 text-[15px] leading-relaxed [&_b]:font-semibold [&_b]:tabular-nums" role="status">
              {held.length ? (
                <p>
                  Fix the box marked in red for <b>{heldNames}</b> to see what you need on the rest.
                </p>
              ) : need.status === 'empty' ? (
                <p className="text-muted">Add components with weights to see what it takes.</p>
              ) : need.status === 'complete' ? (
                <p>
                  All components are graded. Final grade <b>{need.finalPercent.toFixed(1)}%</b>, which is <b>{percentToGrade(need.finalPercent, scale).toFixed(1)}</b>.
                </p>
              ) : need.status === 'locked' ? (
                <p>
                  Locked in. You already have enough for <b>{target.toFixed(1)}</b>.
                </p>
              ) : need.status === 'impossible' ? (
                <p>
                  Out of reach: even 100% on everything left gives <b>{need.bestPossible.toFixed(1)}%</b>.
                </p>
              ) : (
                <p>
                  You need an average of <b>{need.average.toFixed(1)}%</b> on the remaining {trim(need.remainingWeight)}% of the grade.
                </p>
              )}
            </div>
          </div>
        </div>

        {whole > 0 ? (
          <div className="mt-8">
            <GradeTrack
              floor={(summary.earnedPoints / whole) * 100}
              ceiling={((summary.earnedPoints + summary.remainingWeight) / whole) * 100}
              now={summary.average === null ? null : baseline}
              tryout={touched ? projected : null}
              goals={goals}
              target={target}
              // Said from the same figures as the three shown below it.
              label={`Locked in ${trim(summary.earnedPoints)} of ${trim(summary.totalWeight)} points, graded ${trim(summary.gradedWeight)} percent, remaining ${trim(summary.remainingWeight)} percent`}
            />
            <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
              <Stat label="Locked in" value={`${trim(summary.earnedPoints)} of ${trim(summary.totalWeight)}`} swatch="bg-accent-fill" />
              <Stat label="Remaining" value={`${trim(summary.remainingWeight)}%`} swatch="open-work" />
              <Stat label="Graded" value={`${trim(summary.gradedWeight)}%`} />
            </dl>
          </div>
        ) : null}
      </section>

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section aria-label="Components" className="rounded-2xl border border-line bg-surface p-2 shadow-card sm:p-4">
          <div className="flex min-h-11 items-center justify-between gap-3 px-3 pt-2 pb-2">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Components</h2>
            <Button size="sm" variant="tinted" lively onClick={add}>
              <Plus className="size-4" aria-hidden="true" />
              Add component
            </Button>
          </div>

          {components.length === 0 && !removed ? (
            <p className="px-6 pt-8 pb-12 text-center text-[15px] text-balance text-muted">Add quizzes, exams and projects with their weights, as on your syllabus.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {withRemoved(components, removed).map((c) => {
                if (c === 'removed') return <RemovedRow key="removed" removed={removed!} undoRef={undoRef} onUndo={undo} />
                const assessment = tasks.find((t) => t.study?.grade === c.id)
                const name = c.name.trim() || 'component'
                const title = c.name.trim() || 'Untitled component'
                const resultId = `result-${c.id}`
                const bad = hasError(c)
                const percent = bad ? null : scorePercent(c)
                const isOpen = open === c.id
                const points = percent === null ? null : (c.weight * percent) / 100
                const score = c.score === null ? null : `${trim(c.score)}/${trim(c.totalScore ?? DEFAULT_TOTAL)}`
                const spoken = bad
                  ? `${title}, needs a fix, worth ${trim(c.weight)}%`
                  : percent === null
                    ? `${title}, pending, worth ${trim(c.weight)}%`
                    : `${title}, ${score}, ${trim(percent)}%, adds ${trim(points!)} of ${trim(c.weight)} points`
                return (
                  <li key={c.id} className={cn('rounded-2xl transition-colors duration-200', isOpen ? 'bg-fill' : 'hover:bg-fill/70')}>
                    <button
                      type="button"
                      id={`toggle-${c.id}`}
                      aria-expanded={isOpen}
                      aria-controls={`edit-${c.id}`}
                      aria-label={spoken}
                      onClick={() => setOpen(isOpen ? null : c.id)}
                      className="grid w-full cursor-pointer grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-3.5 rounded-2xl px-3 py-3 text-left"
                    >
                      {bad ? (
                        <span className="grid size-9 place-items-center rounded-full bg-bad/10 text-bad" aria-hidden="true">
                          <AlertCircle className="size-[18px]" />
                        </span>
                      ) : (
                        <ScoreRing percent={percent} />
                      )}
                      <span className="min-w-0">
                        <span className={cn('block truncate text-[15px] font-medium', !c.name.trim() && 'text-muted')}>{title}</span>
                        <span className="block text-[13px] text-muted tabular-nums">{trim(c.weight)}% of grade</span>
                      </span>
                      <span className="flex items-center text-right">
                        {bad ? (
                          <span className="text-[13px] font-medium text-bad">Needs a fix</span>
                        ) : percent === null ? (
                          <span className="text-[13px] text-muted">Pending</span>
                        ) : (
                          <>
                            <span className="flex flex-col">
                              <span className="text-[17px] leading-snug font-semibold tabular-nums">{trim(percent)}%</span>
                              <span className="text-[13px] text-muted tabular-nums">{score}</span>
                            </span>
                            <span className="w-[68px] text-sm font-medium text-accent tabular-nums max-sm:hidden">+{trim(points!)}</span>
                          </>
                        )}
                        <ChevronDown className={cn('ml-4 size-4 text-faint transition-transform duration-300 max-sm:ml-2.5', isOpen && 'rotate-180')} aria-hidden="true" />
                      </span>
                    </button>

                    <Reveal open={isOpen} id={`edit-${c.id}`}>
                      <div className="px-3 pt-1 pb-4 sm:pl-[62px]" onKeyDown={closeOnEscape(c)}>
                        {assessment ? (
                          <Button size="sm" variant="tinted" className="mb-3 max-w-full" onClick={() => useUiStore.getState().openDialog({ type: 'task', id: assessment.id })}>
                            <span className="truncate">
                              Open {assessment.title} {assessment.due}
                            </span>
                          </Button>
                        ) : null}
                        <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted">
                          Name
                          <Input
                            id={`name-${c.id}`}
                            aria-label="Component name"
                            maxLength={60}
                            placeholder="Like Quiz 1"
                            className="h-11 bg-surface text-[15px] font-medium text-ink"
                            value={c.name}
                            onChange={(e) => updateComponent(c.id, { name: e.target.value })}
                          />
                        </label>
                        <div className="mt-3 flex items-start gap-x-5 max-sm:gap-x-3">
                          <fieldset className="m-0 min-w-0 border-0 p-0 max-sm:flex-[2.2]">
                            <legend className="sr-only">Score for {name}</legend>
                            <div className="flex items-start gap-2 max-sm:gap-1.5">
                              <NumberField
                                id={`earned-${c.id}`}
                                label="Points earned"
                                name={name}
                                placeholder="Not yet"
                                text={textOf(c, 'score')}
                                error={errorOf(c, 'score')}
                                describedBy={resultId}
                                onText={(t) => edit(c, 'score', t)}
                                onDone={() => done(c, 'score')}
                              />
                              <span className="mt-[30px] text-lg text-faint" aria-hidden="true">
                                /
                              </span>
                              <NumberField
                                id={`total-${c.id}`}
                                label="Total possible"
                                name={name}
                                placeholder={String(DEFAULT_TOTAL)}
                                text={textOf(c, 'total')}
                                error={errorOf(c, 'total')}
                                describedBy={resultId}
                                onText={(t) => edit(c, 'total', t)}
                                onDone={() => done(c, 'total')}
                              />
                            </div>
                          </fieldset>
                          <NumberField
                            id={`weight-${c.id}`}
                            label="Weight"
                            name={name}
                            suffix="%"
                            text={textOf(c, 'weight')}
                            error={errorOf(c, 'weight')}
                            describedBy={resultId}
                            onText={(t) => edit(c, 'weight', t)}
                            onDone={() => done(c, 'weight')}
                          />
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                          <p id={resultId} className="min-w-0 flex-1 text-[13px] text-muted">
                            {bad ? (
                              'Fix the box marked in red to count this in your grade.'
                            ) : percent === null ? (
                              `Not graded yet · worth ${trim(c.weight)}% of the grade`
                            ) : (
                              <>
                                <b className="font-semibold text-ink tabular-nums">{trim(percent)}%</b>
                                {' · adds '}
                                <b className="font-semibold text-ink tabular-nums">{trim(points!)}</b>
                                {` of ${trim(c.weight)} points`}
                              </>
                            )}
                          </p>
                          <button
                            type="button"
                            id={`remove-${c.id}`}
                            aria-label={`Remove ${name}`}
                            title={`Remove ${name}`}
                            onClick={() => remove(c)}
                            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-faint transition-colors hover:bg-bad/10 hover:text-bad"
                          >
                            <Trash2 className="size-[18px]" aria-hidden="true" />
                          </button>
                          <Button variant="ghost" className="bg-surface pointer-coarse:h-11" onClick={() => close(c)}>
                            Done
                          </Button>
                        </div>
                      </div>
                    </Reveal>
                  </li>
                )
              })}
            </ul>
          )}

          {components.length ? (
            <p className="px-3 pt-3 pb-2 text-[13px] text-muted">
              Total weight <b className="font-semibold text-ink tabular-nums">{trim(enteredWeight)}%</b>
              {weightOff ? <span className="ml-2 text-warn">Weights should add up to 100%.</span> : null}
            </p>
          ) : null}
        </section>

        <div className="flex min-w-0 flex-col gap-5">
          {ungraded.length > 0 && summary.totalWeight > 0 ? (
            <section aria-label="What-if" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
              <div className="mb-3 flex min-h-8 items-center justify-between gap-3">
                <h2 className="text-[15px] font-semibold tracking-[-0.01em]">What if</h2>
                {touched ? (
                  <Button size="sm" variant="subtle" onClick={() => setWhatIf({})}>
                    Reset
                  </Button>
                ) : null}
              </div>
              <ul className="flex flex-col gap-1">
                {ungraded.map((c) => {
                  const value = whatIf[c.id] ?? Math.round(summary.average ?? 75)
                  return (
                    <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
                      <label htmlFor={`whatif-${c.id}`} className="truncate text-sm">
                        {c.name || 'Untitled'} <span className="text-xs text-muted">({trim(c.weight)}%)</span>
                      </label>
                      <span className={cn('text-[15px] font-semibold tabular-nums', whatIf[c.id] === undefined && 'text-muted')} aria-hidden="true">
                        {value}%
                      </span>
                      <input
                        id={`whatif-${c.id}`}
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={value}
                        aria-valuetext={`${value} percent`}
                        onChange={(e) => setWhatIf((prev) => ({ ...prev, [c.id]: Number(e.target.value) }))}
                        className="range col-span-2 h-11 w-full"
                        style={{ ['--fill' as string]: `${value}%` }}
                      />
                    </li>
                  )
                })}
              </ul>
              {projected !== null ? (
                <div className="mt-3 border-t border-line pt-5">
                  <p className="text-[13px] text-muted">{held.length ? `Without ${heldNames}, final grade would be` : 'Final grade would be'}</p>
                  <p className="mt-1 flex items-baseline gap-3">
                    <Rolling value={projected} digits={1} suffix="%" className="text-[40px] leading-none font-light tracking-[-0.04em]" />
                    <span className="text-xl leading-none font-semibold text-accent tabular-nums">{percentToGrade(projected, scale).toFixed(1)}</span>
                  </p>
                  {touched && baseline !== null ? (
                    <p className={cn('mt-2 text-[13px] tabular-nums', projected - baseline >= 0 ? 'text-good' : 'text-bad')}>{signed(projected - baseline, 1)} from the current pace</p>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          <ScaleEditor />
        </div>
      </div>
    </>
  )
}

/** On a phone the strip of courses scrolls: the one chosen is never out of sight. */
function intoView(el: HTMLButtonElement | null) {
  el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
}

function Stat({ label, value, swatch }: { label: string; value: string; swatch?: string }) {
  return (
    <div>
      <dt className="flex items-center gap-2 text-[13px] text-muted">
        {swatch ? <i className={cn('h-2 w-3.5 rounded-full', swatch)} /> : null}
        {label}
      </dt>
      <dd className="m-0 mt-0.5 text-[15px] font-semibold tabular-nums">{value}</dd>
    </div>
  )
}

/** The course's components, with the one just removed shown back in its place. */
function withRemoved(list: GradeComponent[], removed: (RemovedComponent & { at: number }) | null): (GradeComponent | 'removed')[] {
  if (!removed) return list
  const out: (GradeComponent | 'removed')[] = [...list]
  out.splice(Math.min(Math.max(removed.at, 0), out.length), 0, 'removed')
  return out
}

/** Where a removed component was: what it held, and one button to bring all of it back. */
function RemovedRow({
  removed,
  undoRef,
  onUndo,
}: {
  removed: RemovedComponent
  undoRef: React.RefObject<HTMLButtonElement | null>
  onUndo: () => void
}) {
  const c = removed.component
  const name = c.name.trim() || 'Component'
  const score = c.score === null ? 'not graded' : `${c.score}/${c.totalScore ?? DEFAULT_TOTAL}`
  return (
    <li className="flex animate-[fade-in_180ms_ease-out] items-center gap-3 rounded-2xl border border-dashed border-line-strong px-3 py-2">
      <p role="status" className="min-w-0 flex-1 text-[13px] text-muted">
        <span className="text-ink">Removed {name}</span> · {score} · {trim(c.weight)}%
      </p>
      <Button ref={undoRef} size="lg" variant="ghost" className="h-11" onClick={onUndo}>
        Undo
      </Button>
    </li>
  )
}
