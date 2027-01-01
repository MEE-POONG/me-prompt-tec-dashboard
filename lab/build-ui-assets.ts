import { copyFile, mkdir, rename, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  FiArrowRight, FiBriefcase, FiChevronLeft, FiChevronRight, FiDatabase, FiTrendingUp, FiClock,
  FiEdit2, FiEye, FiFileText, FiGlobe, FiHome, FiLock, FiLogOut, FiMenu,
  FiPlus, FiRotateCcw, FiSave, FiSearch, FiSettings, FiTrash2, FiUploadCloud, FiUsers, FiX, FiZap,
} from 'react-icons/fi'
import { LuBriefcaseBusiness, LuGraduationCap, LuImage, LuImageUp, LuSave, LuUserRound, LuUserRoundPlus, LuX } from 'react-icons/lu'

const components = {
  add: FiPlus, arrow: FiArrowRight, building: FiBriefcase,
  chevron: FiChevronRight, clear: FiRotateCcw, close: FiX, database: FiDatabase,
  edit: FiEdit2, eye: FiEye, file: FiFileText, internship: FiBriefcase, lock: FiLock, menu: FiMenu,
  overview: FiHome, previous: FiChevronLeft, save: FiSave, search: FiSearch,
  settings: FiSettings, signout: FiLogOut, trash: FiTrash2, upload: FiUploadCloud,
  website: FiGlobe, accounts: FiUsers, ai: FiZap, report: FiTrendingUp, clock: FiClock, revoke: FiLogOut,
  'personnel-user': LuUserRound, 'personnel-add': LuUserRoundPlus, 'personnel-work': LuBriefcaseBusiness, 'personnel-study': LuGraduationCap,
  'personnel-upload': LuImageUp, 'personnel-image': LuImage, 'personnel-save': LuSave, 'personnel-cancel': LuX,
}

const icons = Object.fromEntries(Object.entries(components).map(([name, Component]) => [
  name, renderToStaticMarkup(createElement(Component, { className: 'icon', 'aria-hidden': true, focusable: false })),
]))
const { outputFiles: [app] } = await build({
  absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
  entryPoints: ['lab/ui/app.ts'],
  bundle: true,
  format: 'esm',
  target: 'es2023',
  minify: true,
  write: false,
  banner: { js: 'const reactIcons = ' + JSON.stringify(icons) + ';' },
})
const output = new URL('../dist/ui/', import.meta.url)
await mkdir(output, { recursive: true })
await Promise.all([
  copyFile(new URL('../node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2', import.meta.url),
    new URL('dm-sans-latin.woff2', output)),
  copyFile(new URL('../node_modules/@fontsource-variable/noto-sans-thai/files/noto-sans-thai-thai-wght-normal.woff2', import.meta.url),
    new URL('noto-sans-thai.woff2', output)),
])
const pending = new URL('app.next.js', output)
await writeFile(pending, app.contents)
await rename(pending, new URL('app.js', output))
