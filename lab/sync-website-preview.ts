// Refresh the offline examples only when the public site's catalog changes.
// Run: node lab/sync-website-preview.ts ../me-prompt-tec
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const lib = resolve(process.argv[2] ?? '../me-prompt-tec', 'apps/site/lib')
const { text, media } = JSON.parse(await readFile(resolve(lib, 'website-content.json'), 'utf8'))
const { typographySections, typographyPresets, websiteFonts } = await import(pathToFileURL(resolve(lib, 'website-typography.ts')).href)
const rows = (values: unknown[]) => values.map(value => '    ' + JSON.stringify(value)).join(',\n')
const output = `{
  "text": [
${rows(text)}
  ],
  "media": [
${rows(media)}
  ],
  "sections": ${JSON.stringify(typographySections)},
  "fonts": ${JSON.stringify(Object.fromEntries(Object.entries<{ name: string }>(websiteFonts).map(([id, font]) => [id, font.name])))},
  "heading": [
${rows(typographyPresets.heading)}
  ],
  "body": [
${rows(typographyPresets.body)}
  ]
}
`
await writeFile(new URL('./ui/website-preview-data.json', import.meta.url), output)
