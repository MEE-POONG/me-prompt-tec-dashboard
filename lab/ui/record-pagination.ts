import type { RecordPage } from './contracts.js'
import { actionButton } from './dom.js'

const number = new Intl.NumberFormat('th-TH')
export const lastPage = (result: RecordPage) => Math.max(1, Math.ceil(result.total / result.size))

export function recordCount({ rows, page, size, total, unfilteredTotal }: RecordPage) {
  const start = (page - 1) * size + 1
  const range = rows.length ? 'รายการที่ ' + number.format(start) + (rows.length > 1 ? '–' + number.format(start + rows.length - 1) : '') + ' จาก ' : ''
  const overall = unfilteredTotal === undefined ? '' : ' · ทั้งหมด ' + number.format(unfilteredTotal) + ' รายการ'
  return range + number.format(total) + ' รายการ' + overall
}

export function renderPagination(outlet: HTMLElement, result: RecordPage, go: (page: number) => void) {
  if (!result.total) { outlet.replaceChildren(); return }
  const { page } = result
  const pages = lastPage(result)
  const visible = new Set([1, pages])
  // Keep the controls a consistent width as the number of records grows.
  const start = Math.max(1, Math.min(page - 1, pages - 3))
  for (let p = start; p <= Math.min(pages, start + 3); p++) visible.add(p)
  let previous = 0
  const numbers = [...visible].sort((a, b) => a - b).map(p => {
    const gap = previous > 0 && previous < p - 1 ? '<span aria-hidden="true">…</span>' : ''
    previous = p
    return gap + '<button type="button" data-page="' + p + '" aria-label="หน้า ' + p + '"' +
      (p === page ? ' aria-current="page"' : '') + '>' + number.format(p) + '</button>'
  }).join('')
  outlet.innerHTML = '<span>หน้า ' + number.format(page) + ' / ' + number.format(pages) + '</span>' +
    '<nav class="page-controls" aria-label="เปลี่ยนหน้ารายการ">' +
    actionButton('previous', 'หน้าก่อนหน้า', { iconOnly: true, attributes: 'data-page="' + (page - 1) + '"' + (page === 1 ? ' disabled' : '') }) +
    numbers + actionButton('chevron', 'หน้าถัดไป', { iconOnly: true, attributes: 'data-page="' + (page + 1) + '"' + (page === pages ? ' disabled' : '') }) + '</nav>'
  for (const button of outlet.querySelectorAll<HTMLButtonElement>('button[data-page]')) {
    button.onclick = () => {
      const target = Number(button.dataset.page)
      if (target !== page) go(target)
    }
  }
}
