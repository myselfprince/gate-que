'use client';

import { useEffect, useState } from 'react';
import { topicPathLabel, TOPIC_SUBJECTS } from '@/lib/topic-subjects.mjs';
import common from '../subjectwiseallque/subject-questions.module.css';
import styles from './topicwise.module.css';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const actionLabels = { edit: 'Edited', move: 'Moved', copy: 'Copied', delete: 'Deleted' };
const fieldLabels = { diagram: 'Diagrams', correctOptions: 'Correct options', natAnswer: 'Answer', text: 'Question text' };
const fieldName = field => fieldLabels[field] || field.replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase());
const fieldValue = value => value === null || value === '' ? 'Empty' : typeof value === 'string' ? value : JSON.stringify(value);

function HistoryEntry({ event, chapters }) {
  const label = path => topicPathLabel(chapters, path);
  const count = event.questions.length;
  const summary = event.action === 'sync' ? `Synced ${count} ${count === 1 ? 'question' : 'questions'} across views`
    : event.action === 'delete' ? `Deleted ${label(event.source)}`
    : `${actionLabels[event.action]} ${count === 1 ? '1 question' : `${count} questions`} ${event.action === 'edit' ? 'in' : 'from'} ${label(event.source)}`;
  return <details className={styles.historyEntry}>
    <summary><span>{summary}{event.destination && ` → ${label(event.destination)}`}</span> <time dateTime={event.at}>{dateFormat.format(new Date(event.at))}</time></summary>
    {event.action === 'delete' && <p>{count} {count === 1 ? 'question placement adjusted' : 'questions adjusted'}. {event.uncategorized || 0} moved to Uncategorized.</p>}
    {event.skipped > 0 && <p>{event.skipped} already in the destination.</p>}
    {count > 0 && <ul>{event.questions.map(question => {
      const ref = question.reference;
      return <li key={question.id}>
        <strong>{question.excerpt}</strong>
        <small>{[`GATE ${ref.examPaper}`, ref.year, ref.setNum && `Set ${ref.setNum}`, ref.number].filter(Boolean).join(' · ')} · ID <code>{question.id}</code></small>
        {question.placements && <span>{question.placements.before.map(label).join(' · ')} → {question.placements.after.map(label).join(' · ')}</span>}
        {question.fields && <details className={styles.historyFields}>
          <summary>Changed {Object.keys(question.fields).map(fieldName).join(', ')}</summary>
          <dl>{Object.entries(question.fields).map(([field, change]) => <div key={field}>
            <dt>{fieldName(field)}</dt>
            <dd><strong>Before</strong><span>{fieldValue(change.before)}</span></dd>
            <dd><strong>After</strong><span>{fieldValue(change.after)}</span></dd>
          </div>)}</dl>
        </details>}
      </li>;
    })}</ul>}
  </details>;
}

export default function TopicHistory({ subject }) {
  const { topics, label } = TOPIC_SUBJECTS[subject];
  const base = '/api/topic-questions/history?' + new URLSearchParams({ subject });
  const [state, setState] = useState({ events: [], next: null, error: '', loading: true });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetch(base, { cache: 'no-store', signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'History could not be loaded.');
      if (!controller.signal.aborted) setState({ ...data, error: '', loading: false });
    }).catch(error => {
      if (!controller.signal.aborted) setState({ events: [], next: null, error: error.message, loading: false });
    });
    return () => controller.abort();
  }, [base, attempt]);

  async function loadMore() {
    setState(previous => ({ ...previous, loading: true, error: '' }));
    try {
      const response = await fetch(`${base}&before=${state.next}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'History could not be loaded.');
      setState(previous => ({ events: [...previous.events, ...data.events], next: data.next, error: '', loading: false }));
    } catch (error) { setState(previous => ({ ...previous, error: error.message, loading: false })); }
  }

  return <section className={styles.history} aria-labelledby="topic-history-title">
    <header>
      <div><h2 id="topic-history-title">Action history</h2><p>{label}</p></div>
      <a className={common.secondary} href="/api/topic-questions/history?download=1">Download full history log</a>
    </header>
    {!state.loading && !state.error && !state.events.length && <p>No actions recorded for this subject yet.</p>}
    {state.loading && <p role="status">Loading history…</p>}
    {state.error && <p role="alert" className={common.error}>{state.error} {!state.next && <button type="button" className={common.secondary} onClick={() => setAttempt(count => count + 1)}>Retry</button>}</p>}
    {state.events.map(event => <HistoryEntry key={event.sequence} event={event} chapters={topics} />)}
    {state.next && <button type="button" className={common.secondary} disabled={state.loading} onClick={loadMore}>Load earlier actions</button>}
  </section>;
}
