import { chapterQuestionYear } from './chapter-loading.mjs';
import { storedAnswerText } from './question-answers.mjs';

export const SUBJECT_INDEX_VERSION = 4;
const letters = ['A', 'B', 'C', 'D', 'E'];
const naturalOrder = new Intl.Collator('en', { numeric: true });
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const clean = value => String(value ?? '').trim();
const passageLabel = /^\s*Common data for (?:Questions?\s+)?Q?\d+(?:\.\d+)?\s*(?:and|[-–])\s*Q?\d+(?:\.\d+)?\s*:\s*/i;
const normalize = value => clean(value).normalize('NFC')
  .replace(passageLabel, '').replace(/\[DIAGRAM_PLACEHOLDER\]/gi, '[IMG_1]').replace(/\$|\\[()[\]]/g, '')
  .replace(/([A-Za-z])_\{?([A-Za-z0-9])\}?/g, '$1$2')
  .replace(/acknowledgements/gi, 'acknowledgments')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

function describe(question) {
  const options = letters.map(letter => clean(question['opt' + letter]));
  const optionImages = options.map(option => /^IMG:/i.test(option) ? option.slice(4).trim() : '');
  const figures = clean(question.diagram).split(',').map(name => name.trim()).filter(Boolean);
  const stem = normalize(question.text);
  const code = clean(question.code).replace(/\r\n/g, '\n');
  const year = clean(question.year);
  const exam = JSON.stringify([question.examPaper || 'CS', year]);
  const set = clean(question.setNum);
  const paperNumber = clean(question.paperQuestionNumber);
  const source = question.source;
  const numbered = /^(?:19|20)\d{2}$/.test(year) && /^[1-9]\d{0,2}$/.test(paperNumber);
  const optionKey = options.filter(Boolean).map(option => /^IMG:/i.test(option) ? '[image]'
    : question.isCodeOptions ? option.replace(/\r\n/g, '\n') : normalize(option)).sort();
  const assetNames = figures.concat(optionImages.filter(Boolean));
  return {
    stem, code, exam, set, paperNumber, optionKey, assetNames,
    imageSlots: optionImages.map(Boolean),
    identity: question.syncKey || (numbered ? JSON.stringify([exam, set, paperNumber]) : ''),
    sourceKey: source?.file && source?.questionNumber ? JSON.stringify([source.file, source.questionNumber]) : '',
    quality: Number(Boolean(stem || code)) + 8 * Number(Boolean(assetNames.length))
      + 8 * Number(Boolean(storedAnswerText(question))) + 4 * Number(Boolean(source?.file))
      + 2 * Number(Boolean(source?.verifiedQuestion)) + Number(Boolean(question.gateOverflowUrl || question.solutionUrl))
      - 2 * Number(Boolean(question.manualReview || question.needsManualOptionFix)),
    fingerprint: JSON.stringify([exam, stem, code, optionKey]),
    similarKey: optionKey.length >= 3 && !question.isCodeOptions
      ? JSON.stringify([exam, code, optionKey]) : '',
  };
}

const words = text => text.toLowerCase().match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}.:,;'"?!]/gu) ?? [];
const sensitiveToken = /\d|[^a-z]|^(?:not|no|only|all|any|least|most|minimum|maximum|true|false|except|before|after|without|with|and|or)$/i;
const agreement = new Map([['is', 'are'], ['was', 'were'], ['has', 'have']]);

function minorProseDifference(left, right) {
  // Match small transcription changes only when the request, choices, numbers
  // and operators agree. Shared passages can lead to different questions.
  if (left.includes('\\') || right.includes('\\')) return false;
  const a = words(left), b = words(right);
  if (Math.min(a.length, b.length) < 24 || Math.abs(a.length - b.length) > 2) return false;
  if (!same(a.slice(-18), b.slice(-18))) return false;
  const numbers = text => text.match(/\d+(?:[.:/]\d+)*/g) || [];
  if (!same(numbers(left), numbers(right))) return false;
  if (!same(a.filter(word => sensitiveToken.test(word)), b.filter(word => sensitiveToken.test(word)))) return false;
  let first = 0, aEnd = a.length, bEnd = b.length;
  while (first < aEnd && first < bEnd && a[first] === b[first]) first++;
  while (first < aEnd && first < bEnd && a[aEnd - 1] === b[bEnd - 1]) { aEnd--; bEnd--; }
  if (first === aEnd && first === bEnd) return true;
  // Accept a local agreement difference without matching arbitrary word replacements.
  return aEnd === first + 1 && bEnd === first + 1
    && (a[first] + 's' === b[first] || b[first] + 's' === a[first]
      || agreement.get(a[first]) === b[first] || agreement.get(b[first]) === a[first]);
}

export async function buildSubjectQuestionIndex(chapters, {
  assetHash = async () => '',
  withReferences = questions => questions,
  includeCopies = false,
} = {}) {
  const groups = [];
  const byId = new Map(), byPaper = new Map(), bySource = new Map();
  const byText = new Map(), byChoices = new Map(), hashes = new Map();
  const order = [...chapters].sort((a, b) => naturalOrder.compare(a.chapter, b.chapter));
  function images(entry) {
    return Promise.all(entry.assetNames.map(name => {
      const file = name + entry.ext;
      const origin = entry.question.syncedAssetSource;
      const key = JSON.stringify([origin?.subject, origin?.chapter || entry.ref.chapter, file]);
      if (!hashes.has(key)) hashes.set(key, assetHash(origin?.chapter || entry.ref.chapter, file, origin?.subject));
      return hashes.get(key);
    }));
  }
  async function sameImages(a, b) {
    if (a.assetNames.length !== b.assetNames.length || !same(a.imageSlots, b.imageSlots)) return false;
    if (!a.assetNames.length) return true;
    if (a.ref.chapter === b.ref.chapter && a.ext === b.ext && same(a.assetNames, b.assetNames)
      && same(a.question.syncedAssetSource, b.question.syncedAssetSource)) return true;
    const [left, right] = await Promise.all([images(a), images(b)]);
    return left.every((hash, i) => hash && hash === right[i]);
  }

  for (const { chapter, questions = [] } of order) {
    for (const [position, question] of questions.entries()) {
      if (!question || question.isBlank || !['text', 'code', 'diagram', ...letters.map(letter => 'opt' + letter)]
        .some(field => clean(question[field]))) continue;
      const ref = { chapter, position };
      const entry = { ...describe(question), question, ref, ext: question.ext || '.png' };
      const id = clean(question.id);
      let group = (id && byId.get(id)) || (entry.identity && byPaper.get(entry.identity))
        || (entry.sourceKey && bySource.get(entry.sourceKey));

      if (!group) {
        const candidates = new Set([...(byText.get(entry.fingerprint) || []), ...(byChoices.get(entry.similarKey) || [])]);
        for (const candidate of candidates) {
          if ((entry.set && candidate.set && entry.set !== candidate.set)
            || (entry.paperNumber && candidate.paperNumber && entry.paperNumber !== candidate.paperNumber)
            || (candidate.group.set && entry.set && candidate.group.set !== entry.set)
            || (candidate.group.paperNumber && entry.paperNumber && candidate.group.paperNumber !== entry.paperNumber)) continue;
          if (entry.stem !== candidate.stem && !minorProseDifference(entry.stem, candidate.stem)) continue;
          if (await sameImages(entry, candidate)) { group = candidate.group; break; }
        }
      }
      if (!group) { group = { best: entry, copies: [] }; groups.push(group); }
      if (entry.quality > group.best.quality) group.best = entry;
      if (includeCopies) group.copies.push(ref);
      group.set ||= entry.set;
      group.paperNumber ||= entry.paperNumber;
      if (id) byId.set(id, group);
      if (entry.identity) byPaper.set(entry.identity, group);
      if (entry.sourceKey) bySource.set(entry.sourceKey, group);
      for (const [lookup, key] of [[byText, entry.fingerprint], [byChoices, entry.similarKey]]) {
        if (!key) continue;
        if (!lookup.has(key)) lookup.set(key, []);
        lookup.get(key).push({ ...entry, group });
      }
    }
  }
  const entries = groups.map(group => group.best);
  const questions = await withReferences(entries.map(({ question, ref }) => ({ ...question, assetChapter: ref.chapter })));
  return questions.map((question, index) => ({ ...entries[index].ref, year: chapterQuestionYear(question).trim(),
    ...(includeCopies && { copies: groups[index].copies }) }));
}
