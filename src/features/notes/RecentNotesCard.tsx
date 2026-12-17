import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'
import { plainPreview } from '@/lib/markdown'
import { navigate, openNote } from '@/lib/route'
import { useCourseMap } from '@/store/selectors'
import { useNoteStore } from '@/store/scoped'

export function RecentNotesCard() {
  const notes = useNoteStore((s) => s.notes)
  const courses = useCourseMap()
  const recent = notes.filter((n) => !n.archivedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 4)

  return (
    <Card aria-label="Recent notes">
      <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Recent notes</h3>
        <Button size="sm" variant="text" className="-mr-3" onClick={() => navigate('notes')}>
          Open notes
        </Button>
      </div>
      {recent.length === 0 ? (
        <p className="py-1 text-[15px] text-muted">No notes yet</p>
      ) : (
        <ul className="-mx-3 -mb-2">
          {recent.map((n) => {
            const course = courses.get(n.courseId ?? '')
            return (
              <li key={n.id}>
                <button type="button" onClick={() => openNote(n.id)} className="w-full cursor-pointer rounded-2xl px-3 py-2.5 text-left transition-colors duration-150 hover:bg-fill/60 active:bg-fill">
                  <span className="flex items-center justify-between gap-3">
                    <span className="truncate text-[15px] font-medium">{n.title || 'Untitled note'}</span>
                    {course ? (
                      <span className="inline-flex shrink-0 items-center gap-2 text-[13px] text-muted">
                        <i className="size-2 rounded-full" style={{ background: course.color }} aria-hidden="true" />
                        {course.code}
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block truncate text-[13px] text-muted">{plainPreview(n.body, 90, n.title) || 'Empty note'}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}
