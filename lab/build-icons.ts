import { readFile, writeFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  FiArrowRight, FiBriefcase, FiChevronLeft, FiChevronRight, FiDatabase,
  FiEdit2, FiEye, FiFileText, FiGlobe, FiHome, FiLogOut, FiMenu,
  FiPlus, FiRotateCcw, FiSave, FiSearch, FiSettings, FiTrash2, FiUploadCloud, FiUsers, FiX, FiZap,
} from 'react-icons/fi'

const components = {
  add: FiPlus, arrow: FiArrowRight, building: FiBriefcase,
  chevron: FiChevronRight, clear: FiRotateCcw, close: FiX, database: FiDatabase,
  edit: FiEdit2, eye: FiEye, file: FiFileText, internship: FiBriefcase, menu: FiMenu,
  overview: FiHome, previous: FiChevronLeft, save: FiSave, search: FiSearch,
  settings: FiSettings, signout: FiLogOut, trash: FiTrash2, upload: FiUploadCloud,
  website: FiGlobe, accounts: FiUsers, ai: FiZap,
}

const icons = Object.fromEntries(Object.entries(components).map(([name, Component]) => [
  name, renderToStaticMarkup(createElement(Component, { className: 'icon', 'aria-hidden': true, focusable: false })),
]))
// Keep the browser's existing ES module entry points and ship only the SVG markup.
const dom = new URL('../dist/ui/dom.js', import.meta.url)
const compiled = await readFile(dom, 'utf8')
await writeFile(dom, 'const reactIcons = ' + JSON.stringify(icons) + '\n' + compiled)
