import { animate } from 'framer-motion/dom/mini'
import { defaultPreferences, preferenceOptions, type Preferences } from './management-contracts.js'

const themes = preferenceOptions.theme
const motions = preferenceOptions.motion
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

export function ThemeProvider(main: HTMLElement, dialog: HTMLDialogElement) {
  const root = document.documentElement
  const appearance = document.querySelector<HTMLDetailsElement>('#appearance')!
  const theme = document.querySelector<HTMLSelectElement>('#theme-select')!
  const motion = document.querySelector<HTMLSelectElement>('#motion-select')!
  const name = document.querySelector<HTMLElement>('#theme-name')!
  const system = document.querySelector<HTMLElement>('#system-motion')!
  const toggle = document.querySelector<HTMLButtonElement>('#theme-toggle')!
  const media = matchMedia('(prefers-reduced-motion: reduce)')
  const themeMedia = matchMedia('(prefers-color-scheme: dark)')
  let preferences = { ...defaultPreferences }
  let date = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
  let quickChange: ((patch: Partial<Preferences>) => void) | undefined
  const changes = new EventTarget()
  let transitionTimer: ReturnType<typeof setTimeout> | undefined
  type Entrance = ReturnType<typeof animate>
  let pageEntrance: Entrance | undefined
  let dialogEntrance: Entrance | undefined

  function enter(elements: HTMLElement[]) {
    if (!elements.length || media.matches || root.dataset.motion === 'off' || !preferences.pageMotion) return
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
    const activeTheme = theme.value === 'system' ? themeMedia.matches ? 'midnight' : 'crystal' : theme.value
    const nextMotion = motion.value === 'full' && media.matches ? 'reduced' : motion.value
    if (root.dataset.theme && activeTheme !== root.dataset.theme && nextMotion === 'full') {
      root.classList.add('theme-switching')
      clearTimeout(transitionTimer)
      transitionTimer = setTimeout(() => root.classList.remove('theme-switching'), 400)
    }
    if (nextMotion !== 'full') root.classList.remove('theme-switching')
    root.dataset.theme = activeTheme
    if (root.dataset.motion !== nextMotion || media.matches) {
      pageEntrance?.cancel()
      dialogEntrance?.cancel()
    }
    root.dataset.motion = nextMotion
    name.textContent = [...theme.options].find(option => option.value === activeTheme)?.textContent ?? ''
    toggle.textContent = activeTheme === 'crystal' || activeTheme === 'sunset' ? 'ใช้ธีมมืด' : 'ใช้ธีมสว่าง'
    system.hidden = !media.matches || motion.value !== 'full'
    changes.dispatchEvent(new Event('change'))
  }

  function applyPreferences(next: Preferences) {
    preferences = { ...next }
    theme.value = next.theme
    motion.value = next.motion
    root.dataset.accent = next.accent
    root.dataset.sidebar = next.sidebar
    root.dataset.density = next.density
    root.dataset.text = next.text
    root.dataset.logoMotion = String(next.logoMotion)
    root.dataset.dashboardMotion = String(next.dashboardMotion)
    if (!next.pageMotion) { pageEntrance?.cancel(); dialogEntrance?.cancel() }
    date = new Intl.DateTimeFormat(next.language === 'en' ? 'en-GB' : 'th-TH', {
      dateStyle: next.dateStyle, timeStyle: next.timeStyle, timeZone: next.timeZone || undefined,
    })
    apply()
  }

  function restore() {
    applyPreferences({ ...defaultPreferences, theme: preference(themeKey, themes, 'midnight'), motion: preference(motionKey, motions, 'full') })
  }

  function remember() {
    persist(themeKey, preferences.theme)
    persist(motionKey, preferences.motion)
  }

  restore()
  media.addEventListener('change', apply)
  themeMedia.addEventListener('change', apply)
  theme.addEventListener('change', () => {
    const value = theme.value as Preferences['theme']
    applyPreferences({ ...preferences, theme: value })
    if (quickChange) quickChange({ theme: value })
    else remember()
  })
  motion.addEventListener('change', () => {
    const value = motion.value as Preferences['motion']
    applyPreferences({ ...preferences, motion: value })
    if (quickChange) quickChange({ motion: value })
    else remember()
  })
  toggle.addEventListener('click', () => {
    theme.value = root.dataset.theme === 'crystal' || root.dataset.theme === 'sunset' ? 'midnight' : 'crystal'
    theme.dispatchEvent(new Event('change'))
  })
  window.addEventListener('storage', event => {
    if (!quickChange && (event.key === themeKey || event.key === motionKey || event.key === null)) restore()
  })
  return {
    appearance, applyPreferences, restore, remember,
    subscribe: (handler: () => void) => {
      changes.addEventListener('change', handler)
      return () => changes.removeEventListener('change', handler)
    },
    preferences: () => ({ ...preferences }),
    formatDate: (input: string) => date.format(new Date(input)),
    quickChange: (handler?: (patch: Partial<Preferences>) => void) => { quickChange = handler },
  }
}
