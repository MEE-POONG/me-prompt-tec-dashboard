import { animate } from 'framer-motion/dom/mini'

const themes = ['crystal', 'midnight', 'aurora', 'sunset'] as const
const motions = ['full', 'reduced', 'off'] as const
const themeKey = 'me-prism.theme'
const motionKey = 'me-prism.motion'

function preference<T extends string>(key: string, options: readonly T[], fallback: T): T {
  try {
    const saved = localStorage.getItem(key)
    return options.find(option => option === saved) ?? fallback
  } catch { return fallback }
}

function persist(key: string, value: string) {
  try { localStorage.setItem(key, value) }
  catch { /* Preferences still apply when storage is unavailable. */ }
}

export function installAppearance(main: HTMLElement, dialog: HTMLDialogElement) {
  const root = document.documentElement
  const appearance = document.querySelector<HTMLDetailsElement>('#appearance')!
  const theme = document.querySelector<HTMLSelectElement>('#theme-select')!
  const motion = document.querySelector<HTMLSelectElement>('#motion-select')!
  const name = document.querySelector<HTMLElement>('#theme-name')!
  const system = document.querySelector<HTMLElement>('#system-motion')!
  const media = matchMedia('(prefers-reduced-motion: reduce)')
  type Entrance = ReturnType<typeof animate>
  let pageEntrance: Entrance | undefined
  let dialogEntrance: Entrance | undefined

  function enter(elements: HTMLElement[]) {
    if (!elements.length || media.matches || root.dataset.motion === 'off') return
    const full = root.dataset.motion === 'full'
    return animate(elements, {
      opacity: full ? [.7, 1] : [.85, 1],
      ...(full ? { transform: ['translateY(6px)', 'translateY(0px)'] } : {}),
    }, { duration: full ? .23 : .15, ease: [.22, .68, .25, 1] })
  }

  new MutationObserver(() => {
    pageEntrance?.cancel()
    pageEntrance = enter([...main.querySelectorAll<HTMLElement>(':scope > :is(.page-head,.hero,.panel,.metrics,.access-layout)')])
  }).observe(main, { childList: true })
  new MutationObserver(() => {
    dialogEntrance?.cancel()
    dialogEntrance = dialog.open ? enter([dialog]) : undefined
  }).observe(dialog, { attributes: true, attributeFilter: ['open'] })

  function apply() {
    root.dataset.theme = theme.value
    const nextMotion = motion.value === 'full' && media.matches ? 'reduced' : motion.value
    if (root.dataset.motion !== nextMotion || media.matches) {
      pageEntrance?.cancel()
      dialogEntrance?.cancel()
    }
    root.dataset.motion = nextMotion
    name.textContent = theme.selectedOptions[0].textContent
    system.hidden = !media.matches || motion.value !== 'full'
  }

  function restore() {
    theme.value = preference(themeKey, themes, 'midnight')
    motion.value = preference(motionKey, motions, 'full')
    apply()
  }

  restore()
  media.addEventListener('change', apply)
  theme.addEventListener('change', () => { persist(themeKey, theme.value); apply() })
  motion.addEventListener('change', () => { persist(motionKey, motion.value); apply() })
  window.addEventListener('storage', event => {
    if (event.key === themeKey || event.key === motionKey || event.key === null) restore()
  })
  return appearance
}
