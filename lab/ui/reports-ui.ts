import type { Api } from './contracts.js'
import { element, messageOf } from './dom.js'
import type { AnalyticsReport, ReportSeries } from './management-contracts.js'

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
const number = new Intl.NumberFormat('th-TH')
const palette = ['#428fe8', '#a766e4', '#23a9a5', '#df7850', '#d95aa5', '#7898d6', '#b18a40', '#539c69', '#a46e91', '#8888dd']
const iso = (date: Date) => date.toISOString().slice(0, 10)

function preset(form: HTMLFormElement) {
  const today = new Date()
  const from = new Date(today)
  const period = element<HTMLSelectElement>('[name=period]', form).value
  const recent = element<HTMLSelectElement>('[data-recent]', form).value
  if (recent !== 'custom') {
    from.setUTCDate(from.getUTCDate() - (Number(recent) - 1))
    element<HTMLSelectElement>('[name=period]', form).value = 'day'
  }
  else {
    if (period === 'week') from.setUTCDate(from.getUTCDate() - (from.getUTCDay() + 6) % 7)
    if (period === 'month' || period === 'year') from.setUTCDate(1)
    if (period === 'year') from.setUTCMonth(0)
  }
  element<HTMLInputElement>('[name=start]', form).value = iso(from)
  element<HTMLInputElement>('[name=end]', form).value = iso(today)
}

function summary(row: ReportSeries) {
  const delta = row.total - row.previous
  const change = row.previous ? new Intl.NumberFormat('th-TH', { style: 'percent', signDisplay: 'exceptZero', maximumFractionDigits: 1 }).format(delta / row.previous)
    : (delta > 0 ? '+' : '') + number.format(delta)
  return '<article class="metric management-kpi"><span>' + esc(row.label) + '</span><strong>' + number.format(row.total) +
    '</strong><small><b class="' + (delta > 0 ? 'report-increase' : delta < 0 ? 'report-decrease' : '') + '">' + change +
    '</b> เทียบช่วงก่อนหน้า (' + number.format(row.previous) + ')</small></article>'
}

function reportTable(rows: ReportSeries[]) {
  return '<table><thead><tr><th scope="col">รายการ</th><th scope="col">ช่วงปัจจุบัน</th><th scope="col">ช่วงก่อนหน้า</th><th scope="col">ผลต่าง</th></tr></thead><tbody>' +
    rows.map(row => '<tr><th scope="row">' + esc(row.label) + '</th><td>' + number.format(row.total) + '</td><td>' + number.format(row.previous) + '</td><td>' +
      number.format(row.total - row.previous) + '</td></tr>').join('') + '</tbody></table>'
}

function chart(outlet: HTMLElement, report: AnalyticsReport, row: ReportSeries, mode: string) {
  if (mode === 'donut') {
    const slices = report.series.filter(item => item.total > 0)
    const total = slices.reduce((sum, item) => sum + item.total, 0)
    if (!total) { outlet.innerHTML = '<div class="message">ไม่มีข้อมูลสำหรับช่วงวันที่นี้</div>'; return }
    let angle = 0
    const stops = slices.map((item, i) => {
      const start = angle
      angle += item.total / total * 360
      return palette[i % palette.length] + ' ' + start + 'deg ' + angle + 'deg'
    })
    outlet.innerHTML = '<div class="report-donut-wrap"><div class="report-donut" aria-hidden="true"><strong>' + number.format(total) +
      '</strong></div><div><ul class="report-legend">' + slices.map((item, i) => '<li><button type="button" data-slice="' + i + '"><span>' +
        esc(item.label) + '</span><strong>' + number.format(item.total) + '</strong></button></li>').join('') +
      '</ul><p class="report-chart-value" role="status"></p></div></div>'
    const ring = element('.report-donut', outlet)
    ring.style.background = 'conic-gradient(' + stops.join(',') + ')'
    const buttons = [...outlet.querySelectorAll<HTMLButtonElement>('[data-slice]')]
    buttons.forEach((button, i) => {
      button.style.setProperty('--report-slice', palette[i % palette.length])
      button.onclick = () => {
        buttons.forEach(item => item.setAttribute('aria-pressed', String(item === button)))
        element('.report-chart-value', outlet).textContent = slices[i].label + ' · ' + new Intl.NumberFormat('th-TH', { style: 'percent', maximumFractionDigits: 1 }).format(slices[i].total / total)
      }
      button.setAttribute('aria-pressed', 'false')
    })
    return
  }
  if (mode === 'bar') {
    const max = Math.max(row.total, row.previous, 1)
    outlet.innerHTML = '<div class="report-bars"><label>ช่วงปัจจุบัน <progress max="' + max + '" value="' + row.total + '"></progress><strong>' + number.format(row.total) +
      '</strong></label><label>ช่วงก่อนหน้า <progress max="' + max + '" value="' + row.previous + '"></progress><strong>' + number.format(row.previous) + '</strong></label></div>'
    return
  }
  const highest = Math.max(1, ...row.buckets)
  const top = Math.ceil(highest / 3) * 3
  const x = (i: number) => row.buckets.length === 1 ? 348 : 49 + 568 * i / (row.buckets.length - 1)
  const y = (count: number) => 209 - 186 * count / top
  const path = row.buckets.reduce((d, count, i) => {
    if (!i) return 'M' + x(i) + ' ' + y(count)
    const center = (x(i - 1) + x(i)) / 2
    return d + ' C' + center + ' ' + y(row.buckets[i - 1]) + ' ' + center + ' ' + y(count) + ' ' + x(i) + ' ' + y(count)
  }, '')
  const labelStep = Math.max(1, Math.ceil(report.periods.length / 7))
  outlet.innerHTML = '<svg class="report-line" viewBox="0 0 640 235" aria-label="แนวโน้มตามช่วงเวลา" role="img">' +
    '<defs><linearGradient id="report-trend-line"><stop stop-color="#78aaff"/><stop offset="1" stop-color="#bf7dfa"/></linearGradient>' +
    '<linearGradient id="report-trend-area" x2="0" y2="1"><stop stop-color="#8e9cfb" stop-opacity=".32"/><stop offset="1" stop-color="#8e9cfb" stop-opacity="0"/></linearGradient></defs>' +
    [top, top * 2 / 3, top / 3, 0].map(value => '<path class="report-gridline" d="M49 ' + y(value) + 'H617"/><text x="36" y="' +
      (y(value) + 3) + '" text-anchor="end">' + number.format(value) + '</text>').join('') +
    '<path class="report-area" d="' + path + ' L' + x(row.buckets.length - 1) + ' 209 L' + x(0) + ' 209 Z"/>' +
    '<path class="report-trend" d="' + path + '"/>' +
    report.periods.map((date, i) => i % labelStep === 0 ? '<text x="' + x(i) + '" y="228" text-anchor="middle">' + esc(date.slice(5)) + '</text>' : '').join('') +
    '</svg><label class="report-period-control">เลือกช่วง <select>' +
    report.periods.map((date, i) => '<option value="' + i + '">' + esc(date) + '</option>').join('') +
    '</select></label><p class="report-chart-value" role="status"></p>'
  const date = element<HTMLSelectElement>('select', outlet)
  const label = element('.report-chart-value', outlet)
  const update = () => {
    const i = Number(date.value)
    label.textContent = report.periods[i] + ' · ' + number.format(row.buckets[i])
    const existing = outlet.querySelector('.report-focus')
    existing?.remove()
    const point = document.createElementNS('http://www.w3.org/2000/svg', 'circle')
    point.setAttribute('class', 'report-focus')
    point.setAttribute('cx', String(x(i)))
    point.setAttribute('cy', String(y(row.buckets[i])))
    point.setAttribute('r', '6')
    outlet.querySelector('svg')?.append(point)
  }
  date.onchange = update
  update()
}

export function renderReports(main: HTMLElement, api: Api) {
  main.innerHTML = '<header class="page-head overview-head"><div><p class="management-eyebrow" lang="en">ME WORKSPACE</p>' +
    '<h1 lang="en">Website analytics<span>.</span></h1><p>ดูแนวโน้มและตัวชี้วัดจากข้อมูลระบบตามช่วงเวลา UTC</p></div></header>' +
    '<div class="report-results" aria-live="polite"></div><section class="panel management-panel"><form class="filters report-filters">' +
    '<label>ช่วงเวลา <select data-recent><option value="7">7 วันที่ผ่านมา</option><option value="30">30 วันที่ผ่านมา</option><option value="custom">กำหนดเอง</option></select></label>' +
    '<label>กลุ่มเวลา <select name="period"><option value="day">รายวัน</option><option value="week">รายสัปดาห์</option>' +
    '<option value="month" selected>รายเดือน</option><option value="year">รายปี</option></select></label>' +
    '<label>เริ่ม <input type="date" name="start" required></label><label>ถึง <input type="date" name="end" required></label>' +
    '<button type="submit" class="primary">ดูรายงาน</button></form></section>'
  const form = element<HTMLFormElement>('form', main)
  const results = element('.report-results', main)
  let request = 0

  async function load() {
    const id = ++request
    results.setAttribute('aria-busy', 'true')
    results.innerHTML = '<div class="message" role="status">กำลังคำนวณรายงาน</div>'
    const query = new URLSearchParams()
    for (const [key, value] of new FormData(form)) query.set(key, String(value))
    try {
      const result = await api<AnalyticsReport>('/api/manage/reports?' + query)
      if (id !== request || !results.isConnected) return
      const featuredIds = ['Project', 'InternshipApplication', 'AiExpressSoftware']
      const featured = [...result.series].sort((left, right) => {
        const order = (id: string) => featuredIds.includes(id) ? featuredIds.indexOf(id) : featuredIds.length
        return order(left.id) - order(right.id)
      }).slice(0, 3)
      results.innerHTML = (result.series.length ? '<div class="metrics management-kpis">' + featured.map(summary).join('') + '</div>' : '<div class="message">ยังไม่มีแหล่งข้อมูลที่บัญชีนี้เข้าถึงได้</div>') +
        '<section class="panel management-panel report-chart-panel"><div class="panel-head"><div><h2>แนวโน้มข้อมูล</h2><p>' +
        esc(result.start) + ' ถึง ' + esc(result.end) + ' · เทียบ ' + esc(result.previousStart) + ' ถึง ' + esc(result.previousEnd) + '</p></div>' +
        (result.canExport ? '<div class="management-actions"><a class="button" href="/api/manage/reports?' + esc(query + '&format=csv') + '">CSV</a>' +
          '<a class="button" href="/api/manage/reports?' + esc(query + '&format=xlsx') + '">Excel</a><button type="button" data-print>พิมพ์ / PDF</button></div>' : '') +
        '</div>' + (result.series.length ? '<div class="filters chart-selectors"><label>กราฟ <select name="chart"><option value="line">เส้น</option><option value="bar">แท่ง</option><option value="donut">โดนัท</option></select></label>' +
          '<label>ตัวชี้วัด <select name="series">' + result.series.map(series => '<option value="' + esc(series.id) + '">' + esc(series.label) + '</option>').join('') +
          '</select></label></div><div class="report-chart"></div>' : '') + '</section>' +
        '<section class="panel management-panel"><div class="panel-head"><h2>ข้อมูลรายงาน</h2></div>' +
        '<div class="filters"><input type="search" aria-label="ค้นหาในรายงาน" placeholder="ค้นหาตัวชี้วัด"><label>เรียงตาม <select name="sort"><option value="label">ชื่อ</option><option value="total">ช่วงปัจจุบัน</option><option value="previous">ช่วงก่อนหน้า</option></select></label></div>' +
        '<div class="table-wrap report-table"></div><div class="pager report-pager"></div><div class="report-print-table">' + reportTable(result.series) + '</div>' +
        '<p class="report-unavailable">ไม่มีแหล่งข้อมูลในระบบ · ' + result.unavailable.map(esc).join(' · ') + '</p></section>'
      if (result.series.length) {
        const kind = element<HTMLSelectElement>('[name=chart]', results)
        const choose = element<HTMLSelectElement>('[name=series]', results)
        const draw = () => {
          choose.disabled = kind.value === 'donut'
          chart(element('.report-chart', results), result, result.series.find(row => row.id === choose.value)!, kind.value)
        }
        kind.onchange = draw
        choose.onchange = draw
        draw()
      }
      const print = results.querySelector<HTMLButtonElement>('[data-print]')
      if (print) print.onclick = async () => {
        print.disabled = true
        try {
          await api('/api/manage/reports?' + query + '&format=print')
          if (results.isConnected) window.print()
        } catch (error) { print.textContent = messageOf(error) }
        finally { print.disabled = false }
      }
      const search = element<HTMLInputElement>('input[type=search]', results)
      const sort = element<HTMLSelectElement>('[name=sort]', results)
      const table = element('.report-table', results)
      const pager = element('.report-pager', results)
      let page = 0
      const size = 6
      function redraw() {
        const q = search.value.trim().toLocaleLowerCase()
        const rows = result.series.filter(row => row.label.toLocaleLowerCase().includes(q)).sort((a, b) =>
          sort.value === 'total' ? b.total - a.total : sort.value === 'previous' ? b.previous - a.previous : a.label.localeCompare(b.label, 'th'))
        table.innerHTML = rows.length ? reportTable(rows.slice(page * size, (page + 1) * size)) : '<div class="message">ไม่พบรายการ</div>'
        pager.innerHTML = '<span>' + number.format(rows.length) + ' รายการ</span><div class="management-actions">' +
          '<button type="button" data-prev' + (page ? '' : ' disabled') + '>ก่อนหน้า</button><button type="button" data-next' +
          ((page + 1) * size < rows.length ? '' : ' disabled') + '>ถัดไป</button></div>'
        element<HTMLButtonElement>('[data-prev]', pager).onclick = () => { page--; redraw() }
        element<HTMLButtonElement>('[data-next]', pager).onclick = () => { page++; redraw() }
      }
      sort.onchange = search.oninput = () => { page = 0; redraw() }
      redraw()
    } catch (error) {
      if (id === request) results.innerHTML = '<div class="message error" role="alert">' + esc(messageOf(error)) + '</div>'
    } finally { if (id === request) results.setAttribute('aria-busy', 'false') }
  }
  form.onsubmit = event => { event.preventDefault(); void load() }
  const recent = element<HTMLSelectElement>('[data-recent]', form)
  recent.onchange = () => { if (recent.value !== 'custom') { preset(form); void load() } }
  element<HTMLSelectElement>('[name=period]', form).onchange = () => { recent.value = 'custom'; void load() }
  const end = element<HTMLInputElement>('[name=end]', form)
  end.max = iso(new Date())
  element<HTMLInputElement>('[name=start]', form).max = end.max
  element<HTMLInputElement>('[name=start]', form).addEventListener('change', event => {
    recent.value = 'custom'
    if (!event.isTrusted || !end.value) return
    const start = (event.currentTarget as HTMLInputElement).valueAsNumber
    if (Number.isFinite(start) && start > end.valueAsNumber) end.valueAsNumber = start
  })
  end.onchange = () => { recent.value = 'custom' }
  // Keep the default an elapsed calendar period. The server validates every custom range.
  preset(form)
  void load()
}
