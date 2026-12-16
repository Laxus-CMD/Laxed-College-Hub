import { Check, ListPlus, NotebookText, BookOpen } from 'lucide-react'
import { parseLocalIso } from '@/lib/time'
import { useState } from 'react'
import type { Course } from '@/types'
import { useTaskStore } from '@/store/useTaskStore'
import { useScheduleStore } from '@/store/useScheduleStore'
import { useNoteStore, useGradeStore } from '@/store/scoped'
import { useSettingsStore } from '@/store/useSettingsStore'
import { Button } from '@/components/ui/Button'
import { summarize } from '@/features/grades/gradeMath'

export default function Replay({ course }: { course: Course }) {
  const active = useSettingsStore((s) => s.workspace?.active) ?? 'first'
  const courses = useScheduleStore((s) => s.courses).filter((c) => (c.termId ?? 'first') === active)
  const { tasks, updateTask } = useTaskStore()
  const notes = useNoteStore((s) => s.notes).filter((n) => n.courseId === course.id)
  const grades = useGradeStore((s) => s.components).filter((g) => g.courseId === course.id)
  const summary = summarize(grades)
  const [saved, confirm] = useState('')
  const [target, choose] = useState('')
  const [selected, toggle] = useState<number[]>([])
  const choices = [
    ...(course.syllabus?.rows.filter((r) => r.kind === 'Weekly Plan').map((r) => ({ name: r.name, note: '' })) ?? []),
    ...notes.map((n) => ({ name: n.title, note: n.id })),
  ]
  const exam = tasks.find((t) => t.id === target)
  return (
    <section className="term-stack">
      <h3>Syllabus Replay · {course.code}</h3>
      <details className="term-card">
        <summary>
          Grades{' '}
          <span className="text-xs text-muted">
            {summary.earnedPoints.toFixed(1)} points · {summary.gradedWeight}% graded
          </span>
        </summary>
        {grades.map((g) => (
          <div key={g.id} className="flex justify-between gap-3 border-t border-line py-2">
            <span>
              {g.name}
              <span className="ml-2 text-xs text-muted">{g.weight}%</span>
            </span>
            <span>{g.score === null ? 'Pending' : g.score + ' / ' + (g.totalScore ?? 100)}</span>
          </div>
        ))}
      </details>
      <details className="term-card">
        <summary>Study history</summary>
        {tasks
          .filter((t) => t.courseId === course.id && t.study)
          .map((t) => (
            <div key={t.id} className="border-t border-line py-2">
              {t.done ? 'Done ' : ''}
              {t.title} <span className="text-xs text-muted">{t.due && parseLocalIso(t.due).toLocaleDateString()}</span>
              {t.study?.topics?.map((x, i) => (
                <p key={i}>
                  {x.name} · {x.status}
                </p>
              ))}
            </div>
          ))}
      </details>
      <div>
        <h3>Topics & notes</h3>
        {!choices.length && <p>No linked material yet.</p>}
        {choices.map((x, i) => (
          <label className="choice-row" key={i}>
            <input
              type="checkbox"
              checked={selected.includes(i)}
              onChange={(e) => toggle(e.target.checked ? [...selected, i] : selected.filter((j) => i !== j))}
            />{' '}
            {x.note ? <NotebookText size={16} /> : <BookOpen size={16} />}
            {x.name}
          </label>
        ))}
      </div>
      <select aria-label="Current checklist" value={target} onChange={(e) => choose(e.target.value)}>
        <option value="">Choose active assessment</option>
        {tasks
          .filter((t) => !t.done && !t.study?.parent && t.kind === 'assignment' && courses.some((c) => c.id === t.courseId))
          .map((t) => (
            <option key={t.id} value={t.id}>
              {courses.find((c) => c.id === t.courseId)?.code} · {t.title}
            </option>
          ))}
      </select>
      {saved && (
        <p role="status" className="notice">
          <Check size={16} />
          Added to {saved}
        </p>
      )}
      <div className="term-footer">
        <Button
          variant="primary"
          size="lg"
          disabled={!exam || !selected.length}
          onClick={() => {
            if (!exam) return
            const topics = [...(exam.study?.topics ?? [])]
            for (const i of selected) {
              const x = choices[i]
              if (x && !topics.some((o) => o.name === x.name && o.note === x.note)) topics.push({ ...x, status: 'Unreviewed' })
            }
            updateTask(exam.id, { study: { ...exam.study, topics } })
            confirm(exam.title)
            toggle([])
          }}
        >
          <ListPlus size={17} />
          Add to checklist
        </Button>
      </div>
    </section>
  )
}
