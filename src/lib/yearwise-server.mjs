import fs from 'node:fs/promises';
import path from 'node:path';
import { YEARWISE_SLUG } from './yearwise.mjs';

const root = path.join(process.cwd(), 'data', 'yearwise');
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));

export async function readYearwiseCatalog() {
  const data = await readJson(path.join(root, 'catalog.json'));
  if (data.version !== 1 || !Array.isArray(data.papers)) throw new Error('The year-wise catalog is invalid.');
  return data.papers;
}

export async function readYearwisePaper(slug) {
  if (typeof slug !== 'string' || !YEARWISE_SLUG.test(slug)) return null;
  const catalog = await readYearwiseCatalog();
  const listed = catalog.find(paper => paper.slug === slug);
  if (!listed) return null;
  return readListedPaper(listed);
}

async function readListedPaper(listed) {
  const { slug } = listed;
  const paper = await readJson(path.join(root, 'papers', slug + '.json'));
  if (paper.slug !== slug || !Array.isArray(paper.questions) || paper.questions.length !== listed.questionCount) {
    throw new Error('The selected paper is incomplete.');
  }
  return paper;
}

let archive;
export function readYearwiseArchive() {
  archive ||= readYearwiseCatalog().then(catalog => Promise.all(catalog.map(readListedPaper)))
    .catch(error => { archive = undefined; throw error; });
  return archive;
}
