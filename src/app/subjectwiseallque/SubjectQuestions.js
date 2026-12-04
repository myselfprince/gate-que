'use client';

import Link from 'next/link';
import { memo, useEffect, useRef, useState } from 'react';
import MockQuestion, { MockOption } from '@/components/mock/MockQuestion';
import QuestionLink from '@/components/QuestionLink';
import QuestionSyncDialog, { QuestionSyncButton, useQuestionSyncAccess } from '@/components/QuestionSync';
import { storedAnswerText } from '@/lib/question-answers.mjs';
import { normalizeGateOverflowUrl, normalizeSolutionUrl } from '@/lib/solution-links.mjs';
import { DEFAULT_SUBJECT_QUESTION_ORDER, SUBJECT_QUESTION_BATCH, SUBJECT_QUESTION_ORDERS } from '@/lib/subject-questions.mjs';
import { questionHeaderLabel } from '@/lib/paper-reference.mjs';
import SubjectExport from './SubjectExport';
import styles from './subject-questions.module.css';

const base = '/api/subject-questions';
const letters = ['A', 'B', 'C', 'D', 'E'];
const title = value => value.replace(/^\d+\.\s*/, '');
const formatDate = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' });

async function getJson(url, options) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'The questions could not be loaded. Try again.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function CountSummary({ onSubject }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function load(refresh = false) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const data = await getJson(base + '/summary', { method: refresh ? 'POST' : 'GET', signal: controller.signal });
      setRows(data.subjects);
    } catch (error) {
      if (!controller.signal.aborted) setError(error.message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <details className={styles.summary} onToggle={event => { if (event.currentTarget.open && !rows && !error) load(); }}>
    <summary>Question counts by subject</summary>
    <div className={styles.summaryBody} aria-busy={busy}>
      {busy && <p role="status">{rows ? 'Checking for changes…' : 'Loading counts. Subjects without a saved count will be counted now.'}</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {rows && <ul className={styles.counts}>{rows.map(row => <li key={row.subject}>
        <button type="button" onClick={() => onSubject(row.subject)}>
          <span>{title(row.subject)}</span><strong>{row.total.toLocaleString('en-IN')}</strong>
          <small>Counted {formatDate.format(new Date(row.countedAt))}</small>
        </button>
      </li>)}</ul>}
      {(rows || error) && <button className={styles.secondary} type="button" disabled={busy} onClick={() => load(Boolean(rows))}>
        {rows ? 'Update counts' : 'Retry counts'}
      </button>}
    </div>
  </details>;
}

export const QuestionCard = memo(function QuestionCard({ question, topicLabel, actions, answerText, preview = false }) {
  const headingId = `${preview ? 'preview-question' : 'question'}-${question.exportNumber}`;
  const content = { ...question, lazyImages: !preview };
  const answer = answerText ?? storedAnswerText(question);
  const links = [[question.solutionUrl, normalizeSolutionUrl, 'Video solution'], [question.gateOverflowUrl, normalizeGateOverflowUrl, 'GATE Overflow']]
    .flatMap(([url, normalize, label]) => {
      try { const href = normalize(url); return href ? [{ href, label }] : []; }
      catch { return []; }
    });
  return <article className={styles.question} aria-labelledby={headingId}>
    <header className={styles.cardHeading}>
      <strong id={headingId}>{question.questionHref && !preview
        ? <QuestionLink href={question.questionHref} label={`${question.printedLabel} in Subjectwise All Questions`}>{question.printedLabel}</QuestionLink>
        : question.printedLabel}</strong>
      <span>{questionHeaderLabel(question)}</span>
      <span className={styles.chapter}>{topicLabel || title(question.assetChapter)}</span>
      {actions}
    </header>
    <MockQuestion key={preview ? question.key : undefined} question={content} lazyMath={!preview}>
      <ul className={styles.options}>{letters.filter(letter => question['opt' + letter]).map(letter =>
        <li key={letter}><strong>{letter}.</strong><MockOption question={content} text={question['opt' + letter]} /></li>)}</ul>
    </MockQuestion>
    {(answer || question.specialNote || links.length > 0) && <details className={styles.answer} open={preview || undefined}>
      <summary>{answer ? (preview ? 'Answer' : 'Show answer') : 'Notes & solutions'}</summary>
      {answer && <p><strong>{answer}</strong></p>}
      {question.specialNote && <p>{question.specialNote}</p>}
      {links.length > 0 && <div className={styles.actions}>{links.map(({ href, label }) =>
        <a key={label} href={href} target="_blank" rel="noreferrer">{label} ↗</a>)}</div>}
    </details>}
  </article>;
});

export default function SubjectQuestions() {
  const canSync = useQuestionSyncAccess();
  const [syncSource, setSyncSource] = useState(null);
  const [subjects, setSubjects] = useState(null);
  const [catalogError, setCatalogError] = useState('');
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [subject, setSubject] = useState('');
  const [order, setOrder] = useState(DEFAULT_SUBJECT_QUESTION_ORDER);
  const [view, setView] = useState(null);
  const [loading, setLoading] = useState('');
  const [error, setError] = useState(null);
  const request = useRef(null);
  useEffect(() => {
    const controller = new AbortController();
    getJson(base, { signal: controller.signal }).then(data => { setSubjects(data.subjects); setCatalogError(''); }, error => {
      if (!controller.signal.aborted) setCatalogError(error.message);
    });
    return () => controller.abort();
  }, [catalogAttempt]);
  useEffect(() => () => request.current?.abort(), []);

  async function load(nextSubject, nextOrder, previous = null, all = false) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setLoading(previous ? (all ? 'all' : 'next') : 'first');
    try {
      let current = previous;
      do {
        const params = new URLSearchParams({ subject: nextSubject, order: nextOrder });
        if (current) {
          params.set('offset', current.questions.length);
          params.set('revision', current.revision);
        }
        const page = await getJson(base + '?' + params, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (current && !page.questions.length && current.questions.length < page.total) {
          const stopped = new Error('Additional questions could not be loaded. Reload the subject to continue.');
          stopped.status = 409;
          throw stopped;
        }
        current = { ...page, questions: [...(current?.questions || []), ...page.questions] };
        setView(current);
      } while (all && current.questions.length < current.total);
    } catch (error) {
      if (!controller.signal.aborted) setError(error);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading('');
      }
    }
  }

  function chooseSubject(nextSubject) {
    if (nextSubject === subject) return;
    setSubject(nextSubject);
    setView(null);
    setError(null);
    if (nextSubject) load(nextSubject, order);
    else { request.current?.abort(); setLoading(''); }
  }

  function chooseOrder(nextOrder) {
    if (nextOrder === order) return;
    setOrder(nextOrder);
    if (subject) load(subject, nextOrder);
  }

  const orderPending = view && view.order !== order;
  const remaining = view ? view.total - view.questions.length : 0;
  const reload = () => { setView(null); load(subject, order); };
  return <main className={styles.workspace}>
    <header className={styles.hero}>
      <div><Link href="/" className={styles.back}>← Creator workspace</Link><h1>All questions by subject</h1>
        <p>Browse unique questions across chapters and export them in the selected order.</p></div>
    </header>
    <CountSummary onSubject={chooseSubject} />
    <section className={styles.picker} aria-label="Question list controls">
      <label>Subject<select id="subject-question-picker" value={subject} disabled={!subjects} onChange={event => chooseSubject(event.target.value)}>
        <option value="">{subjects ? 'Choose a subject' : catalogError ? 'Subjects unavailable' : 'Loading subjects…'}</option>
        {(subjects || (subject ? [subject] : [])).map(name => <option value={name} key={name}>{title(name)}</option>)}
      </select></label>
      <label>Sort questions<select id="subject-question-order" value={order} onChange={event => chooseOrder(event.target.value)}>
        {Object.entries(SUBJECT_QUESTION_ORDERS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      {catalogError && <p role="alert" className={styles.error}>{catalogError} <button type="button" className={styles.secondary} onClick={() => setCatalogAttempt(value => value + 1)}>Retry</button></p>}
    </section>
    {loading === 'first' && <p role="status" className={styles.empty}>Loading {title(subject)} questions…</p>}
    {error && (!view || orderPending || error.status === 409) && <div className={styles.problem} role="alert"><p>{error.message}</p>
      <button type="button" className={styles.secondary} onClick={reload}>Reload subject</button>
    </div>}
    {view?.total === 0 && !orderPending && <p className={styles.empty}>No saved questions for {title(subject)}.</p>}
    {view?.total > 0 && <SubjectExport key={subject} subject={subject} view={view} stale={orderPending || error?.status === 409} onReload={reload} />}
    {view?.total > 0 && !orderPending && (
      <section aria-labelledby="subject-question-list">
        <div className={styles.listHeading}>
          <h2 id="subject-question-list">{title(subject)}</h2>
          <p role="status">{view.questions.length.toLocaleString('en-IN')} of {view.total.toLocaleString('en-IN')} unique questions loaded</p>
        </div>
        <div className={styles.questions}>{view.questions.map(question => <QuestionCard question={question} key={question.key}
          actions={canSync && question.syncSource && <QuestionSyncButton label={question.printedLabel}
            onClick={() => setSyncSource(question.syncSource)} />} />)}</div>
        {remaining > 0 && error?.status !== 409 && <div className={styles.pagination} aria-busy={Boolean(loading)}>
          <button type="button" className={styles.primary} disabled={Boolean(loading)} onClick={() => load(subject, order, view)}>
            {loading === 'next' ? 'Loading…' : `Load next ${Math.min(SUBJECT_QUESTION_BATCH, remaining)}`}
          </button>
          <button type="button" className={styles.secondary} disabled={Boolean(loading)} onClick={() => load(subject, order, view, true)}>
            {loading === 'all' ? 'Loading remaining questions…' : `Load all remaining (${remaining})`}
          </button>
          {error && <p role="alert" className={styles.error}>{error.message}</p>}
        </div>}
      </section>
    )}
    {syncSource && <QuestionSyncDialog source={syncSource} onClose={() => setSyncSource(null)} onApplied={reload} />}
  </main>;
}
