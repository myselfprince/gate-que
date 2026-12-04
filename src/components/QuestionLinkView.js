'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { QuestionCard } from '@/app/subjectwiseallque/SubjectQuestions';
import styles from '@/app/subjectwiseallque/subject-questions.module.css';
import { QUESTION_PAGES, questionLoginHref } from '@/lib/question-links.mjs';
import QuestionSyncDialog, { QuestionSyncButton, useQuestionSyncAccess } from './QuestionSync';

function LinkedQuestion({ query, view }) {
  const { title, path } = QUESTION_PAGES[view];
  const canSync = useQuestionSyncAccess();
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  const [syncSource, setSyncSource] = useState(null);
  const reload = () => { setState({}); setAttempt(count => count + 1); };
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      const params = new URLSearchParams(query);
      params.set('view', view);
      try {
        const response = await fetch('/api/question-link?' + params, { cache: 'no-store' });
        const payload = await response.json().catch(() => ({}));
        if (current) setState(response.ok ? payload : { ...payload, status: response.status,
          error: payload.error || 'The linked question could not be loaded.' });
      } catch {
        if (current) setState({ error: 'The linked question could not be loaded. Try again.' });
      }
    }, 0);
    return () => { current = false; clearTimeout(timer); };
  }, [query, view, attempt]);

  const { question, source, location, answer, error, status, alternatives, notice } = state;
  return <main className={styles.workspace}>
    <header className={styles.hero}>
      <div>
        <Link className={styles.back} href={path}>← {title}</Link>
        <h1>{question ? `${question.printedLabel} in ${title}` : 'Question link'}</h1>
        {location && <p>{location}</p>}
      </div>
    </header>
    {!question && !error && <p className={styles.empty} role="status">Opening saved question…</p>}
    {error && <div className={styles.problem} role="alert">
      <p>{error}</p>
      {status === 401 && <Link className={styles.secondary} href={questionLoginHref(`${path}?${query}`)}>Sign in</Link>}
      {![401, 404, 422].includes(status) && <button type="button" className={styles.secondary} onClick={reload}>Retry</button>}
      {alternatives?.length > 0 && <ul>{alternatives.map(item => <li key={item.href}><Link href={item.href}>{item.title}</Link></li>)}</ul>}
    </div>}
    {notice && <p role="status" className={styles.empty}>{notice}</p>}
    {question && <QuestionCard question={question} preview answerText={answer}
      actions={canSync && source && <QuestionSyncButton label={question.printedLabel} onClick={() => setSyncSource(source)} />} />}
    {syncSource && <QuestionSyncDialog source={syncSource} onClose={() => setSyncSource(null)} onApplied={reload} />}
  </main>;
}

function Route({ view, children }) {
  const params = useSearchParams();
  if (!params.has('question')) return children;
  const query = params.toString();
  return <LinkedQuestion key={query} query={query} view={view} />;
}

export default function QuestionLinkView({ view, children }) {
  return <Suspense fallback={<p className={styles.empty} role="status">Loading {QUESTION_PAGES[view].title}…</p>}>
    <Route view={view}>{children}</Route>
  </Suspense>;
}
