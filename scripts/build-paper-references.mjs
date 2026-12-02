// Build the compact cross-reference from the locally provided GateOverflow PDFs
// and the reviewed chapter-to-paper links. The source PDFs remain external.
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { paperDiscussionId, printedPaperLabel } from '../src/lib/paper-reference.mjs';

const readJson = async file => JSON.parse(await readFile(file, 'utf8'));
const index = await readJson(process.argv[2] || 'tmp/gateoverflow/index.json');
if (index.format !== 'gateoverflow-pdf-index-v1') throw new Error('Expected a local GateOverflow PDF index.');
const links = [];
const items = new Map();
const evidence = [];
for (const row of index.questions) {
  const exam = { 'GATE CSE': 'CS', 'GATE IT': 'IT' }[row.exam];
  const id = paperDiscussionId(row.url);
  const printed = row.question.replace(/^(\d+),\s*([ivx]+)\b/i, '$1-$2').split(/[,|]/, 1)[0].replace(/\.\s+.*$/, '').trim();
  const label = printedPaperLabel(printed);
  if (!exam || !label) continue;
  const number = row.section ? row.section + ' ' + label : label;
  if (id) {
    links.push([id, exam, row.year, row.set, number]);
    if (row.id) items.set(row.volume + ' ' + row.id, id);
  }
  if (row.text) evidence.push([exam, row.year, row.set, number, id, row.text]);
}
const copies = [];
for (const file of (await readdir('data/papers')).filter(file => /^gate-(?:cs|it)-\d{4}\.json$/.test(file)).sort()) {
  const paper = await readJson('data/papers/' + file);
  for (const q of paper.questions) {
    const origin = q.source?.copiedFrom;
    if (origin?.questionId && origin.subject && origin.chapter && (!origin.scope || origin.scope === 'full-question')) {
      copies.push([origin.questionId, origin.subject, origin.chapter, paper.slug, Number(q.paperQuestionNumber)]);
    }
  }
}
const topics = [];
for (const file of (await readdir('data/topic-answers')).filter(file => file.endsWith('.json')).sort()) {
  const chapter = await readJson('data/topic-answers/' + file);
  for (const question of chapter.questions) {
    const archive = [], discussions = new Set();
    for (const source of question.sources) {
      if (!source.agrees) continue;
      const fromPaper = source.kind === 'year-paper' && source.ref.match(/^data\/papers\/(gate-(?:cs|it)-\d{4})\.json Q([1-9]\d*)\b/);
      if (fromPaper) archive.push([fromPaper[1], Number(fromPaper[2])]);
      if (source.kind !== 'gateoverflow-pdf') continue;
      const fromPdf = source.ref.match(/\b(filter1_volume[123]\.pdf)\s+(?:item\s+)?(\d+\.\d+\.\d+)\b/i);
      const url = source.ref.match(/https:\/\/(?:www\.)?gateoverflow\.in\/\d+[^\s]*/i)?.[0];
      const id = fromPdf ? items.get(fromPdf[1].toLowerCase() + ' ' + fromPdf[2]) : paperDiscussionId(url);
      if (id) discussions.add(id);
    }
    if (archive.length || discussions.size) {
      topics.push([question.id, chapter.subject, chapter.chapter, question.contentSha256, archive, [...discussions]]);
    }
  }
}
const product = {
  version: 1,
  volumes: Object.fromEntries(index.volumes.map(volume => [volume.file.split(/[\\/]/).at(-1), volume.sha256])),
  // Reviewed rows pin a question ID and content hash to a year-paper entry.
  links, copies, topics, evidence, reviewed: await readJson('data/paper-reference-reviews.json'),
};
const entries = Object.entries(product).map(([name, value]) => {
  const json = Array.isArray(value) ? '[\n' + value.map(row => '    ' + JSON.stringify(row)).join(',\n') + '\n  ]' : JSON.stringify(value);
  return '  ' + JSON.stringify(name) + ': ' + json;
});
await writeFile('data/gate-paper-references.json', '{\n' + entries.join(',\n') + '\n}\n', 'utf8');
console.log(`${links.length} PDF links, ${copies.length} reviewed chapter copies, and ${topics.length} topic review links indexed.`);
