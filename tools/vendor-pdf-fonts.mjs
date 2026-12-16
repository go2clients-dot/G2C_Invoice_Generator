import { readFileSync, writeFileSync, copyFileSync } from 'node:fs'

const source = new URL('../node_modules/@fontsource/inter/', import.meta.url)
const target = new URL('../shared/', import.meta.url)
const fonts = ['latin-400', 'latin-700', 'latin-ext-400'].map(name =>
  readFileSync(new URL('files/inter-' + name + '-normal.woff', source)).toString('base64'))
writeFileSync(new URL('pdf-fonts.ts', target),
  '// Inter font subsets, licensed under the SIL Open Font License. See Inter-OFL.txt.\n' +
  'export const fontData = ' + JSON.stringify(fonts, null, 2) + '\n')
copyFileSync(new URL('LICENSE', source), new URL('Inter-OFL.txt', target))
