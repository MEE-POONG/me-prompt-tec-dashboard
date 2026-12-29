import { strToU8, zipSync } from 'fflate'
import type { Collection, DatabaseClient } from './database-types.ts'
import type { RecordData } from './ui/contracts.ts'
import { reportPeriods, type AnalyticsReport, type ReportPeriod } from './ui/management-contracts.ts'

const DAY = 86400000
const defaultSources = [
  ['Project', 'publishedAt', 'ผลงานที่เผยแพร่'],
  ['Person', 'publishedAt', 'โปรไฟล์บุคลากรที่เผยแพร่'],
  ['Partner', 'publishedAt', 'พันธมิตรที่เผยแพร่'],
  ['Service', 'publishedAt', 'บริการที่เผยแพร่'],
  ['NetworkNode', 'publishedAt', 'จุดในโครงข่ายที่เผยแพร่'],
  ['InternshipCohort', 'publishedAt', 'รุ่นฝึกงานที่เผยแพร่'],
  ['InternshipApplication', 'submittedAt', 'ใบสมัครฝึกงาน'],
  ['AiExpressSoftware', 'submittedAt', 'ซอฟต์แวร์ที่ส่ง'],
  ['AiExpressPrompt', 'submittedAt', 'พรอมต์ที่ส่ง'],
] as const
const unavailable = ['การเข้าชมเว็บไซต์', 'ข้อความติดต่อลูกค้า', 'วันเผยแพร่ข้อความหน้าเว็บไซต์']
const invalid = () => Object.assign(new Error('เลือกช่วงวันที่ที่ถูกต้อง ภายใน 366 วัน'), { status: 422 })
const iso = (date: Date) => date.toISOString().slice(0, 10)

function readDate(value: string) {
  const date = new Date(value + 'T00:00:00Z')
  if (!/^(19[7-9]\d|20\d{2}|21\d{2})-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+date) || iso(date) !== value) throw invalid()
  return date
}

function bucket(date: Date, period: ReportPeriod) {
  const result = new Date(date)
  if (period === 'week') result.setUTCDate(result.getUTCDate() - (result.getUTCDay() + 6) % 7)
  if (period === 'month' || period === 'year') result.setUTCDate(1)
  if (period === 'year') result.setUTCMonth(0)
  return result
}

function nextBucket(date: Date, period: ReportPeriod) {
  const next = new Date(date)
  if (period === 'year') next.setUTCFullYear(next.getUTCFullYear() + 1)
  else if (period === 'month') next.setUTCMonth(next.getUTCMonth() + 1)
  else next.setUTCDate(next.getUTCDate() + (period === 'week' ? 7 : 1))
  return next
}

export async function analytics(
  url: URL, authDb: DatabaseClient, can: (resource: string, permission: 'view' | 'export') => boolean,
  store: (name: string) => Collection<RecordData>, admin: boolean,
): Promise<AnalyticsReport> {
  const period = (url.searchParams.get('period') || 'day') as ReportPeriod
  if (!reportPeriods.includes(period)) throw invalid()
  const today = iso(new Date())
  const start = readDate(url.searchParams.get('start') ?? today)
  const end = readDate(url.searchParams.get('end') ?? today)
  const until = new Date(+end + DAY)
  if (+until <= +start || +until - +start > 366 * DAY || iso(end) > today) throw invalid()
  const prior = new Date(+start - (+until - +start))
  const periods: string[] = []
  for (let cursor = bucket(start, period); cursor < until; cursor = nextBucket(cursor, period)) periods.push(iso(cursor))
  const matchDate = (from: Date, to: Date) => ({ $gte: { $date: from.toISOString() }, $lt: { $date: to.toISOString() } })
  async function series(id: string, field: string, label: string, delegate: Pick<Collection<unknown>, 'aggregateRaw' | 'count'>) {
    const [raw, previous] = await Promise.all([
      delegate.aggregateRaw({ pipeline: [
        { $match: { [field]: matchDate(start, field === 'publishedAt' ? new Date(Math.min(+until, Date.now())) : until) } },
        { $group: { _id: { $dateToString: {
          date: { $dateTrunc: { unit: period, date: '$' + field, timezone: 'UTC', ...(period === 'week' && { startOfWeek: 'monday' }) } },
          timezone: 'UTC', format: '%Y-%m-%d',
        } }, count: { $sum: 1 } } },
      ] }),
      delegate.count({ where: { [field]: { gte: prior, lt: start } } }),
    ])
    if (!Array.isArray(raw)) throw new Error('Invalid analytics response')
    const counts = new Map(raw.map(row => [String(row._id), Number(row.count)]))
    const buckets = periods.map(date => counts.get(date) ?? 0)
    return { id, label, total: buckets.reduce((sum, count) => sum + count, 0), previous, buckets }
  }
  const jobs = defaultSources.filter(([id]) => can(id, 'view')).map(([id, field, label]) => series(id, field, label, store(id)))
  if (admin) jobs.push(series('AccountActivity', 'occurredAt', 'กิจกรรมบัญชีที่บันทึก', authDb.backofficeAudit))
  return {
    start: iso(start), end: iso(end), previousStart: iso(prior), previousEnd: iso(new Date(+start - DAY)), periods,
    series: await Promise.all(jobs), unavailable, canExport: can('Reports', 'export'),
  }
}

function reportRows(report: AnalyticsReport) {
  return [
    ['ช่วงรายงาน (UTC)', report.start, report.end],
    ['ช่วงก่อนหน้า (UTC)', report.previousStart, report.previousEnd],
    ['ไม่มีแหล่งข้อมูล', ...report.unavailable],
    [],
    ['รายการ', 'ช่วงปัจจุบัน', 'ช่วงก่อนหน้า', ...report.periods],
    ...report.series.map(series => [series.label, series.total, series.previous, ...series.buckets]),
  ]
}

export function reportFile(report: AnalyticsReport, format: 'csv' | 'xlsx') {
  const rows = reportRows(report)
  if (format === 'csv') return {
    type: 'text/csv; charset=utf-8',
    bytes: Buffer.from('\uFEFF' + rows.map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\r\n')),
  }
  const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const sheet = rows.map(row => '<row>' + row.map(value => typeof value === 'number'
    ? '<c><v>' + value + '</v></c>' : '<c t="inlineStr"><is><t>' + xml(value) + '</t></is></c>').join('') + '</row>').join('')
  return {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: zipSync({
      '[Content_Types].xml': strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
      '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/workbook.xml': strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ME Reports" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + sheet + '</sheetData></worksheet>'),
    }),
  }
}
