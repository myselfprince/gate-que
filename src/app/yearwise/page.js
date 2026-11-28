import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { hasValidSession, isAuthRequired } from '@/lib/auth';
import { readYearwiseCatalog, readYearwisePaper } from '@/lib/yearwise-server.mjs';
import { selectYearwisePaper } from '@/lib/yearwise.mjs';
import PaperFilters from './PaperFilters';
import YearwiseWorkspace from './YearwiseWorkspace';
import styles from './yearwise.module.css';

export const metadata = {
  title: 'GATE year-wise practice | G4Gate',
  description: 'Practice GATE CS and IT papers from 1995–2026 and create custom G4Gate PDF and LaTeX exports.',
};

export default async function YearwisePage({ searchParams }) {
  if (isAuthRequired() && !hasValidSession({ cookies: await cookies() })) redirect('/login');
  const catalog = await readYearwiseCatalog();
  const { selected } = selectYearwisePaper(catalog, await searchParams);
  const paper = await readYearwisePaper(selected.slug);
  return <main className={styles.page}>
    <div className={styles.container}>
      <Link className={styles.home} href="/">← Workspace</Link>
      <header className={styles.heading}>
        <h1>Year-wise practice</h1>
        <p>GATE CS and IT · 1995–2026</p>
      </header>
      <PaperFilters catalog={catalog} paper={selected} />
      <YearwiseWorkspace key={paper.slug} paper={paper} />
    </div>
  </main>;
}
