import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { canSyncQuestions, hasValidSession, isAuthRequired } from '@/lib/auth';
import { questionLoginHref } from '@/lib/question-links.mjs';
import { readYearwiseCatalog, readYearwisePaper } from '@/lib/yearwise-server.mjs';
import { selectYearwisePaper, yearwiseHref, yearwiseQuestionIndex } from '@/lib/yearwise.mjs';
import PaperFilters from './PaperFilters';
import YearwiseWorkspace from './YearwiseWorkspace';
import styles from './yearwise.module.css';

export const metadata = {
  title: 'GATE year-wise practice | G4Gate',
  description: 'Practice GATE CS and IT papers from 1995–2026 and create custom G4Gate PDF and LaTeX exports.',
};

export default async function YearwisePage({ searchParams }) {
  const filters = await searchParams;
  const session = { cookies: await cookies() };
  if (isAuthRequired() && !hasValidSession(session)) {
    const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => typeof value === 'string'));
    redirect(questionLoginHref('/yearwise?' + query));
  }
  const catalog = await readYearwiseCatalog();
  const { selected } = selectYearwisePaper(catalog, filters);
  let paper = await readYearwisePaper(selected.slug);
  const exactPaper = (filters.year === undefined || filters.year === selected.year)
    && (filters.paper === undefined || filters.paper === selected.examPaper)
    && (filters.set === undefined || filters.set === (selected.setNum || '1') || filters.set === selected.setNum);
  const missingQuestion = filters.question !== undefined
    && (!exactPaper || yearwiseQuestionIndex(paper.questions, filters.question) < 0);
  let correctionsUnavailable = false;
  if (!missingQuestion) {
    try {
      const { applyYearwiseEdits, readYearwiseEdits } = await import('@/lib/yearwise-edits');
      paper = applyYearwiseEdits(paper, await readYearwiseEdits([selected.slug]));
    } catch (error) {
      console.error('Yearwise corrections unavailable:', error.name);
      correctionsUnavailable = true;
    }
  }
  return <main className={styles.page}>
    <div className={styles.container}>
      <Link className={styles.home} href="/">← Workspace</Link>
      <header className={styles.heading}>
        <h1>Year-wise practice</h1>
        <p>GATE CS and IT · 1995–2026</p>
      </header>
      <PaperFilters catalog={catalog} paper={selected} />
      {correctionsUnavailable && <p role="status">Saved corrections are temporarily unavailable. Showing the archived paper.</p>}
      {missingQuestion ? <section className={styles.unavailable} aria-label="Question unavailable">
        <p>This Yearwise link does not identify a question in the selected paper.</p>
        <Link className={styles.home} href={yearwiseHref(selected)}>Browse {selected.title}</Link>
      </section> : <YearwiseWorkspace key={paper.slug} paper={paper} canSync={canSyncQuestions(session)} />}
    </div>
  </main>;
}
