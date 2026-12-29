const logoViewBox = '17 27 251 116'
const logo = '<svg class="me-logo-original" viewBox="' + logoViewBox + '" focusable="false">' +
  '<use class="me-logo-depth" href="#me-silhouette" x="1.6" y="2.6"/>' +
  '<use href="#me-mark" x="17" y="27" width="251" height="116"/></svg>'
const sheen = '<svg class="me-logo-sheen" viewBox="' + logoViewBox + '" focusable="false"><use href="#me-silhouette"/></svg>'
const pieces = [
  { facet: 'cyan', x: -25, y: 22, z: -42, pitch: 24, yaw: -32, roll: -14 },
  { facet: 'ice', x: -19, y: -26, z: 60, pitch: -20, yaw: 41, roll: 17 },
  { facet: 'blue', x: 5, y: -30, z: -58, pitch: 36, yaw: -27, roll: -12 },
  { facet: 'deep', x: -5, y: 26, z: 40, pitch: -29, yaw: 31, roll: 18 },
  { facet: 'violet', x: 24, y: 29, z: -38, pitch: 34, yaw: -32, roll: -17 },
  { facet: 'top', x: 25, y: -22, z: 50, pitch: -24, yaw: 37, roll: 14 },
  { facet: 'mid', x: 31, y: -4, z: -47, pitch: 22, yaw: -34, roll: 10 },
  { facet: 'base', x: 28, y: 24, z: 47, pitch: -33, yaw: 38, roll: -12 },
]
const tones = ['cyan', 'blue', 'purple', 'magenta', 'orange']
const stars = [
  [51, 122, 1.35], [116, 53, 1.65], [187, 203, 1], [281, 45, 1.6], [393, 100, 1.5],
  [366, 206, 1.35], [77, 211, 1.4], [135, 181, .8], [213, 31, .9], [266, 222, 1.3],
  [330, 55, .85], [416, 160, 1.1], [97, 101, .9], [322, 191, 1.2], [233, 187, .8],
]
const systemMotion = matchMedia('(prefers-reduced-motion: reduce)')
const finePointer = matchMedia('(hover: hover) and (pointer: fine)')
let disconnect: (() => void) | undefined

export function deactivateMELogoAnimation() {
  disconnect?.()
  disconnect = undefined
}

/** Enhances a decorative host, independent of account and data loading. */
export function MELogoAnimation(stage: HTMLElement, { playIntro = false } = {}) {
  deactivateMELogoAnimation()
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const lite = (memory !== undefined && memory <= 4) || navigator.hardwareConcurrency <= 4 || !finePointer.matches
  const fullMotion = () => {
    const data = document.documentElement.dataset
    return !systemMotion.matches && data.motion === 'full' && data.logoMotion !== 'false' &&
      (!stage.closest('.hero') || data.dashboardMotion !== 'false')
  }
  const intro = playIntro && fullMotion() && !document.hidden
  stage.classList.toggle('is-lite', lite)
  stage.classList.add(intro ? 'is-intro' : 'is-living')
  stage.setAttribute('aria-hidden', 'true')
  stage.innerHTML = '<div class="me-logo-halo"></div><div class="me-logo-charge"></div><div class="me-logo-fusion"></div>' +
    '<svg class="me-logo-orbits" viewBox="0 0 440 248" focusable="false">' +
    '<ellipse cx="220" cy="124" rx="178" ry="52" transform="rotate(-15 220 124)"/>' +
    '<ellipse cx="220" cy="124" rx="157" ry="57" transform="rotate(24 220 124)"/>' +
    '<g class="me-logo-particles">' + stars.slice(0, lite ? 7 : stars.length).map(([x, y, r], i) =>
      '<circle class="me-star-' + tones[i % tones.length] + '" cx="' + x + '" cy="' + y + '" r="' + r + '"/>').join('') +
    '</g></svg><div class="me-logo-perspective"><div class="me-logo-float">' + logo + '</div></div>'

  const mark = stage.querySelector<HTMLElement>('.me-logo-float')!
  const host = stage.parentElement!
  let visible = false
  let frame = 0

  function finish() {
    stage.classList.remove('is-intro')
    mark.querySelector('.me-logo-fragments')?.remove()
    mark.querySelector('.me-logo-sheen')?.remove()
    stage.classList.add('is-living')
  }

  function resetPointer() {
    cancelAnimationFrame(frame)
    stage.style.removeProperty('--me-parallax-x')
    stage.style.removeProperty('--me-parallax-y')
  }

  function syncMotion() {
    const active = visible && !document.hidden && fullMotion()
    stage.classList.toggle('is-active', active)
    if (!fullMotion()) finish()
    if (!active) resetPointer()
  }

  const inView = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    syncMotion()
  })
  inView.observe(stage)
  const preferences = new MutationObserver(syncMotion)
  preferences.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion', 'data-logo-motion', 'data-dashboard-motion'] })
  document.addEventListener('visibilitychange', syncMotion)

  function parallax(event: PointerEvent) {
    if (lite || !stage.classList.contains('is-active') || !stage.classList.contains('is-living')) return
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const box = host.getBoundingClientRect()
      stage.style.setProperty('--me-parallax-x', ((event.clientY - box.top) / box.height - .5) * -10 + 'deg')
      stage.style.setProperty('--me-parallax-y', ((event.clientX - box.left) / box.width - .5) * 15 + 'deg')
    })
  }

  host.addEventListener('pointermove', parallax, { passive: true })
  host.addEventListener('pointerleave', resetPointer)
  disconnect = () => {
    resetPointer()
    inView.disconnect()
    preferences.disconnect()
    document.removeEventListener('visibilitychange', syncMotion)
    host.removeEventListener('pointermove', parallax)
    host.removeEventListener('pointerleave', resetPointer)
  }

  if (intro) {
    const fragments = document.createElement('div')
    fragments.className = 'me-logo-fragments'
    pieces.forEach(({ facet, x, y, z, pitch, yaw, roll }, index) => {
      const fragment = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      fragment.setAttribute('class', 'me-logo-fragment')
      fragment.setAttribute('viewBox', logoViewBox)
      fragment.setAttribute('focusable', 'false')
      fragment.innerHTML = '<use href="#me-' + facet + '"/>'
      fragment.style.setProperty('--me-fragment-offset', x + '%, ' + y + '%, ' + (lite ? 0 : z) + 'px')
      fragment.style.setProperty('--me-fragment-rotation', 'rotateX(' + pitch + 'deg) rotateY(' + yaw + 'deg) rotateZ(' + roll + 'deg)')
      fragment.style.setProperty('--me-fragment-delay', 800 + index * 33 + 'ms')
      fragment.style.setProperty('--me-fragment-duration', 1200 - index * 33 + 'ms')
      fragments.append(fragment)
    })
    mark.firstElementChild?.addEventListener('animationend', finish, { once: true })
    mark.append(fragments)
    if (!lite) mark.insertAdjacentHTML('beforeend', sheen)
  }
}
