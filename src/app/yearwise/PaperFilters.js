'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { selectYearwisePaper, yearwiseHref } from '@/lib/yearwise.mjs';
import styles from './yearwise.module.css';

export default function PaperFilters({ catalog, paper }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { years, exams, sets } = selectYearwisePaper(catalog, { year: paper.year, paper: paper.examPaper, set: paper.setNum });
  function change(values) {
    const { selected } = selectYearwisePaper(catalog, values);
    if (selected.slug !== paper.slug) startTransition(() => router.push(yearwiseHref(selected), { scroll: false }));
  }
  return <div className={styles.filters} aria-label="Select a question paper" role="group" aria-busy={pending}>
    <label>Year
      <select value={paper.year} onChange={event => change({ year: event.target.value, paper: paper.examPaper })} disabled={pending}>
        {years.map(year => <option key={year} value={year}>{year}</option>)}
      </select>
    </label>
    <label>Paper
      <select value={paper.examPaper} onChange={event => change({ year: paper.year, paper: event.target.value })} disabled={pending}>
        {exams.map(exam => <option key={exam} value={exam}>{exam}</option>)}
      </select>
    </label>
    {sets.length > 1 && <label>Set
      <select value={paper.setNum} onChange={event => change({ year: paper.year, paper: paper.examPaper, set: event.target.value })} disabled={pending}>
        {sets.map(set => <option value={set.setNum} key={set.slug}>Set {set.setNum}</option>)}
      </select>
    </label>}
    {pending && <span className={styles.loading} role="status">Loading paper…</span>}
  </div>;
}
