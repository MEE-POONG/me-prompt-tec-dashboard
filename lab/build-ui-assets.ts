import { mkdir, rename, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  FiArrowRight, FiBriefcase, FiChevronLeft, FiChevronRight, FiDatabase, FiBarChart2,
  FiEdit2, FiEye, FiFileText, FiGlobe, FiHome, FiLogOut, FiMenu,
  FiPlus, FiRotateCcw, FiSave, FiSearch, FiSettings, FiTrash2, FiUploadCloud, FiUsers, FiX, FiZap,
} from 'react-icons/fi'

const components = {
  add: FiPlus, arrow: FiArrowRight, building: FiBriefcase,
  chevron: FiChevronRight, clear: FiRotateCcw, close: FiX, database: FiDatabase,
  edit: FiEdit2, eye: FiEye, file: FiFileText, internship: FiBriefcase, menu: FiMenu,
  overview: FiHome, previous: FiChevronLeft, save: FiSave, search: FiSearch,
  settings: FiSettings, signout: FiLogOut, trash: FiTrash2, upload: FiUploadCloud,
  website: FiGlobe, accounts: FiUsers, ai: FiZap, report: FiBarChart2,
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
const pending = new URL('app.next.js', output)
await writeFile(pending, app.contents)
await rename(pending, new URL('app.js', output))
