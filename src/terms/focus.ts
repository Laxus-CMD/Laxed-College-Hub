import { useFocusLauncher } from '@/features/pomodoro/focusLauncher'
import { navigate } from '@/lib/route'
export function focus(title: string) {
  const launch = useFocusLauncher.getState().launch
  if (launch) launch({ task: title })
  else {
    const stop = useFocusLauncher.subscribe((s) => {
      if (s.launch) {
        stop()
        s.launch({ task: title })
      }
    })
    window.setTimeout(stop, 3000)
    navigate('overview')
  }
}
