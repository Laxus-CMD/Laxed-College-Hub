import {lazy,Suspense} from 'react'
import {useCanStore} from '@/sync/useSyncStore'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { ColorField } from '@/components/ui/ColorField'
import { Input, Label } from '@/components/ui/Field'
import { Dialog } from '@/components/ui/Dialog'
import { COURSE_COLORS, nextCourseColor, suggestedColors } from '@/lib/courseColors'
import { deleteCourse } from '@/store/actions'
import { useScheduleStore } from '@/store/scoped'
import { useUiStore } from '@/store/useUiStore'

const Setup=lazy(()=>import('@/terms/Setup'))

/** Add or edit a course. */
export function CourseDialog({ id, syllabus = false }: { id?: string; syllabus?: boolean }) {
  const enabled=useCanStore('syllabus')
  const [setup,showSetup]=useState(syllabus && enabled)
  const close = useUiStore((s) => s.closeDialog)
  const courses = useScheduleStore((s) => s.courses)
  const addCourse = useScheduleStore((s) => s.addCourse)
  const updateCourse = useScheduleStore((s) => s.updateCourse)
  const existing = courses.find((c) => c.id === id)

  const [code, setCode] = useState(existing?.code ?? '')
  const [name, setName] = useState(existing?.name ?? '')
  const [units, setUnits] = useState(String(existing?.units ?? 3))
  const [color, setColor] = useState(() => existing?.color ?? nextCourseColor(courses.map((c) => c.color)))
  // Worked out once, so the row never changes under the pointer.
  const [few] = useState(() => suggestedColors(color, courses.filter((c) => c.id !== id).map((c) => c.color)))
  const [professor, setProfessor] = useState(existing?.professor ?? '')
  const [email, setEmail] = useState(existing?.professorEmail ?? '')
  const [hours, setHours] = useState(existing?.officeHours ?? '')
  const [armed, setArmed] = useState(false)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!code.trim()) return
    const data = {
      code: code.trim(),
      name: name.trim(),
      units: Math.max(0, Number(units) || 0),
      color,
      professor: professor.trim() || undefined,
      professorEmail: email.trim() || undefined,
      officeHours: hours.trim() || undefined,
    }
    if (existing) updateCourse(existing.id, data)
    else addCourse(data)
    close()
  }

  if(setup&&existing)return <Dialog title={existing.code} wide="document" onClose={close}><div className="term-tools"><Suspense fallback="Loading syllabus..."><Setup courseId={existing.id} close={close}/></Suspense></div></Dialog>
  return (
    <Dialog title={existing ? 'Edit course' : 'Add course'} onClose={close}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Label label="Course code">
            <Input data-autofocus required maxLength={20} value={code} onChange={(e) => setCode(e.target.value)} placeholder="CS 101" />
          </Label>
          <Label label="Units">
            <Input type="number" required min={0} max={12} step={0.5} value={units} onChange={(e) => setUnits(e.target.value)} />
          </Label>
        </div>
        <Label label="Course name">
          <Input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="Data Structures" />
        </Label>
        <ColorField legend="Color" colors={COURSE_COLORS} few={few} value={color} onChange={setColor} sample={code.trim() || 'Course'} />
        <div className="grid gap-3 sm:grid-cols-2">
          <Label label="Professor (optional)">
            <Input maxLength={60} value={professor} onChange={(e) => setProfessor(e.target.value)} />
          </Label>
          <Label label="Professor email (optional)">
            <Input type="email" maxLength={80} value={email} onChange={(e) => setEmail(e.target.value)} />
          </Label>
        </div>
        <Label label="Office hours (optional)">
          <Input maxLength={80} value={hours} onChange={(e) => setHours(e.target.value)} placeholder="Tuesdays, 2:00 to 4:00 PM" />
        </Label>
        {existing&&enabled&&<Button type="button" onClick={()=>showSetup(true)}>Syllabus and study plans</Button>}
        {existing ? (
          <p className="text-xs text-faint">Deleting a course also deletes its classes and grade components. Its tasks and notes stay.</p>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-2.5">
          {existing ? (
            <Button
              variant={armed ? 'destructive' : 'danger'}
              onClick={() => {
                if (!armed) {
                  setArmed(true)
                  return
                }
                close()
                deleteCourse(existing.id)
              }}
            >
              {armed ? 'Click again to delete' : 'Delete course'}
            </Button>
          ) : null}
          <span className="flex-1" />
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary">
            {existing ? 'Save course' : 'Add course'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
