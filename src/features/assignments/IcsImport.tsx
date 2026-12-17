import { Link2, ArrowRight, Check } from 'lucide-react'
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton'
import { useTerm } from '@/store/terms'
import { useMemo, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Select, Textarea } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { matchCourse, parseIcs, type IcsItem } from '@/lib/ics'
import { parseLocalIso, plural } from '@/lib/time'
import { useScheduleStore, useTaskStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

function formatDue(item: IcsItem): string {
  const d = parseLocalIso(item.due)
  const date = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  return item.allDay ? date : `${date}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}

/** Import deadlines from a Canvas calendar feed (.ics file or pasted text). */
export function IcsDialog() {
  const close = useUiStore((s) => s.closeDialog)
  const showToast = useUiStore((s) => s.showToast)
  const courses = useScheduleStore((s) => s.courses)
  const tasks = useTaskStore((s) => s.tasks)
  const importTasks = useTaskStore((s) => s.importTasks)

  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [courseFor, setCourseFor] = useState<Record<string, string>>({})
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const term = useTerm()
  const [links, link] = useState<Record<string, string>>({})
  const items = useMemo(
    () =>
      Array.from(
        new Map(
          parseIcs(text).map((i) => {
            const externalId = (term.id === 'first' ? i.externalId : term.id + '|' + i.externalId).slice(0, 500)
            return [externalId, { ...i, externalId }]
          }),
        ).values(),
      ),
    [text, term.id],
  )
  const prior = (i: IcsItem) => tasks.find((t) => t.externalId === i.externalId)
  const isNew = (i: IcsItem) => prior(i)?.due !== i.due
  const chosenCourse = (i: IcsItem) => courseFor[i.externalId] ?? matchCourse(i.courseHint, courses)?.id ?? ''
  const candidates = (i: IcsItem) => {
    const type = (s: string) => s.toLowerCase().match(/quiz|exam|midterm|final|test|project/)?.[0]
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
    return tasks
      .filter((t) => !t.externalId && !t.study?.parent && (!chosenCourse(i) || t.courseId === chosenCourse(i)))
      .map((t) => {
        const exact = norm(i.title) === norm(t.title)
        const score =
          (exact ? 5 : 0) +
          (type(i.title) && type(i.title) === type(t.title) ? 2 : 0) +
          (i.due.slice(0, 10) === t.due?.slice(0, 10) ? 2 : 0)
        return { t, score }
      })
      .sort((a, b) => b.score - a.score)
  }
  const match = (i: IcsItem) => {
    const saved = prior(i)
    if (saved) return saved
    const options = candidates(i)
    const chosen = links[i.externalId]
    if (chosen !== undefined) return options.find((x) => x.t.id === chosen)?.t
    // Only preselect a unique same-course syllabus title in single-event review.
    const exact = options.filter((x) => x.score >= 5)
    return items.length === 1 && chosenCourse(i) && exact.length === 1 && exact[0].t.study?.grade ? exact[0].t : undefined
  }
  const [busy, wait] = useState(false)
  const selected = items.filter((i) => isNew(i) && !skipped.has(i.externalId))

  // What went wrong, in plain words. The dialog stays open so nothing typed or chosen is lost.
  const [problem, setProblem] = useState<{ kind: 'file' | 'import'; text: string } | null>(null)

  const load = async (file: File | undefined) => {
    if (!file || busy) return
    wait(true)
    setProblem(null)
    try {
      const read = await file.text()
      setFileName(file.name)
      setText(read)
      setSkipped(new Set())
      setCourseFor({})
      link({})
    } catch {
      setProblem({ kind: 'file', text: `${file.name} could not be read. It may have moved or be open in another program.` })
    } finally {
      wait(false)
    }
  }

  const toggle = (id: string) =>
    setSkipped((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  // Importing twice adds nothing twice: tasks already here are matched by the calendar's own ids and skipped.
  const doImport = () => {
    try {
      const linkedItems = selected.filter((i) => match(i))
      if (new Set(linkedItems.map((i) => match(i)!.id)).size < linkedItems.length) {
        setProblem({ kind: 'import', text: 'Choose a separate assessment for each event.' })
        return
      }
      for (const i of linkedItems) useTaskStore.getState().updateTask(match(i)!.id, { externalId: i.externalId, due: i.due, source: 'ics' })
      const added =
        linkedItems.length +
        importTasks(
          selected
            .filter((i) => !match(i))
            .map((i) => ({
              kind: i.kind,
              title: i.title,
              courseId: chosenCourse(i) || undefined,
              due: i.due,
              externalId: i.externalId,
            })),
        )
      close()
      showToast({
        message:
          single && linked ? (prior(single) ? 'Date updated.' : 'Linked ' + linked.title + '.') : `Imported ${plural(added, 'task')}.`,
      })
    } catch {
      setProblem({
        kind: 'import',
        text: 'The deadlines could not be added just now. Your tasks are unchanged, and nothing was added twice.',
      })
    }
  }

  const single = selected.length === 1 ? selected[0] : undefined
  const linked = single && match(single)
  const action =
    single && linked
      ? prior(single)
        ? 'Update date'
        : /quiz/i.test(linked.title)
          ? 'Link quiz'
          : /exam/i.test(linked.title)
            ? 'Link exam'
            : 'Link assessment'
      : selected.length
        ? 'Import ' + plural(selected.length, 'task')
        : 'Import'
  return (
    <Dialog title="Import from Canvas" onClose={close} wide>
      <div className="canvas-import">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            void load(e.dataTransfer.files[0])
          }}
          className={cn(
            'flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-dashed px-3 py-3 text-center transition-colors',
            dragging ? 'border-accent bg-accent/10' : 'border-line-strong',
          )}
        >
          <Upload className="size-5 text-muted" aria-hidden="true" />
          <p className="text-sm">{fileName ? fileName : 'Drop an .ics file here'}</p>
          <Button size="sm" pending={busy} onClick={() => fileInput.current?.click()}>
            Choose file
          </Button>
          <input
            ref={fileInput}
            type="file"
            accept=".ics,text/calendar"
            hidden
            aria-label="Calendar file"
            onChange={(e) => {
              void load(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>
        <div className="mt-3">
          <label className="mb-1.5 block text-[13px] text-muted" htmlFor="ics-paste">
            Or paste the file text
          </label>
          <Textarea
            id="ics-paste"
            disabled={busy}
            className="h-20 font-mono text-xs"
            placeholder="BEGIN:VCALENDAR"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              link({})
              setSkipped(new Set())
              setFileName('')
            }}
          />
        </div>

        {problem ? (
          <div role="alert" className="mt-3 flex flex-wrap items-center gap-2.5 text-[13px] text-bad">
            <p className="min-w-48 flex-1">{problem.text}</p>
            {problem.kind === 'file' ? (
              <Button size="sm" onClick={() => fileInput.current?.click()}>
                Choose another file
              </Button>
            ) : (
              <Button size="sm" onClick={doImport}>
                Retry import
              </Button>
            )}
          </div>
        ) : null}

        <LoadingRegion loading={busy} label="Reading calendar" skeleton={<Skeleton className="mt-4 h-28 rounded-2xl" />}>
          {text.trim() ? (
            items.length === 0 ? (
              <p role="alert" className="mt-3 text-[13px] text-bad">
                No deadlines found. This does not look like a Canvas calendar (.ics) file.
                <Button size="sm" className="ml-2.5" onClick={() => fileInput.current?.click()}>
                  Choose another file
                </Button>
              </p>
            ) : (
              <ul className="mt-4 grid gap-3" aria-label="Deadlines found">
                {items.map((i) => {
                  const fresh = isNew(i),
                    task = match(i),
                    saved = prior(i)
                  const count = task ? tasks.filter((t) => !t.done && t.study?.parent === task.id).length : 0
                  const options = candidates(i)
                  const date = task?.due
                    ? parseLocalIso(task.due).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        ...(task.due.includes('T') ? { hour: 'numeric', minute: '2-digit' } : {}),
                      })
                    : 'No date'
                  return (
                    <li key={i.externalId} className="term-card view-in">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                          <input
                            type="checkbox"
                            className="size-4 accent-accent-fill"
                            checked={fresh && !skipped.has(i.externalId)}
                            disabled={!fresh}
                            onChange={() => toggle(i.externalId)}
                            aria-label={'Import ' + i.title}
                          />
                          {saved ? (fresh ? 'Date changed' : 'Already imported') : task ? 'Review link' : 'New event'}
                        </label>
                        <Select
                          aria-label={'Course for ' + i.title}
                          className="w-32 text-xs"
                          value={saved?.courseId ?? chosenCourse(i)}
                          disabled={!fresh || !!saved}
                          onChange={(e) => {
                            setCourseFor({ ...courseFor, [i.externalId]: e.target.value })
                            link({ ...links, [i.externalId]: '' })
                          }}
                        >
                          <option value="">No course</option>
                          {courses.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div className="mt-2 flex items-center gap-2 rounded-xl bg-fill p-3 text-sm">
                        {task && fresh && (
                          <>
                            <div className="min-w-0 flex-1 break-words">
                              <p className="mb-1 text-xs text-muted">{saved ? 'Current' : task.study?.grade ? 'Syllabus' : 'Tasks'}</p>
                              <strong>{task.title}</strong>
                              <p className="text-xs text-muted">{date}</p>
                            </div>
                            <ArrowRight size={16} className="shrink-0 text-muted" />
                          </>
                        )}
                        <div className="min-w-0 flex-1 break-words">
                          <p className="mb-1 text-xs text-muted">Canvas</p>
                          <strong>{i.title}</strong>
                          <p className="text-xs font-medium text-accent">{formatDue(i)}</p>
                        </div>
                      </div>
                      {fresh && !saved && options.length > 0 && (
                        <Select
                          className="mt-3 text-[13px]"
                          aria-label={'Link ' + i.title}
                          value={task?.id ?? ''}
                          onChange={(e) => link({ ...links, [i.externalId]: e.target.value })}
                        >
                          <option value="">Create separately</option>
                          {options.map(({ t, score }) => (
                            <option key={t.id} value={t.id}>
                              {score >= 2 ? 'Suggested · ' : ''}
                              {t.title} · {t.due?.slice(0, 10) ?? 'No deadline'} · {courses.find((c) => c.id === t.courseId)?.code}
                            </option>
                          ))}
                        </Select>
                      )}
                      {task && fresh && (
                        <p className="mt-2 text-xs text-muted">
                          Use the Canvas date. Keep grades and checklists.
                          {count ? ' Review ' + plural(count, 'study block') + ' in Study plan.' : ''}
                        </p>
                      )}
                    </li>
                  )
                })}
              </ul>
            )
          ) : null}
        </LoadingRegion>
        <div className="term-footer mt-4">
          <span className="flex-1" />
          <Button variant="subtle" onClick={close}>
            Cancel
          </Button>
          <Button size="lg" variant="primary" disabled={busy || selected.length === 0} onClick={doImport}>
            {linked ? <Link2 size={16} /> : <Check size={16} />}
            {action}
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
