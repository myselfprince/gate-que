import fs from 'node:fs/promises';
import path from 'node:path';

const nimbusFaces = [
  ['Regular', 'm', 'n'],
  ['Bold', 'b', 'n'],
  ['Italic', 'm', 'it'],
  ['BoldItalic', 'b', 'it'],
];

export function pdfFontPreamble(fontFamily, fontRoot = 'fonts') {
  if (fontFamily !== 'nimbus-sans') return '';
  const declarations = nimbusFaces.flatMap(([variant, series, shape]) => {
    const name = 'NimbusSans-' + variant;
    return [
      `\\pdfmapline{+${name} ${name} "enclmec ReEncodeFont" <lm-ec.enc <${fontRoot}/${name}.pfb}`,
      `\\DeclareFontShape{T1}{gatenimbus}{${series}}{${shape}}{<-> ${fontRoot}/${name}}{}`,
    ];
  });
  return [
    '\\DeclareFontFamily{T1}{gatenimbus}{}',
    ...declarations,
    '\\DeclareFontShape{T1}{gatenimbus}{bx}{n}{<->ssub * gatenimbus/b/n}{}',
    '\\DeclareFontShape{T1}{gatenimbus}{bx}{it}{<->ssub * gatenimbus/b/it}{}',
    '\\renewcommand{\\familydefault}{gatenimbus}',
    '\\input{glyphtounicode}',
    '\\pdfgentounicode=1',
  ].join('\n');
}

export async function pdfFontFiles(fontFamily) {
  if (fontFamily !== 'nimbus-sans') return [];
  const directory = path.join(process.cwd(), 'data', 'pdf-fonts', 'nimbus-sans');
  const files = nimbusFaces.flatMap(([variant]) => ['pfb', 'tfm'].map(ext => `NimbusSans-${variant}.${ext}`));
  return Promise.all([...files, 'LICENSE', 'COPYING', 'README.md'].map(async file =>
    [file, await fs.readFile(path.join(directory, file))]));
}

export async function writePdfFontFiles(fontFamily, directory) {
  const files = await pdfFontFiles(fontFamily);
  if (!files.length) return;
  const fonts = path.join(directory, 'fonts');
  await fs.mkdir(fonts, { recursive: true });
  await Promise.all(files.map(([file, bytes]) => fs.writeFile(path.join(fonts, file), bytes)));
}
