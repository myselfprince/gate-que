'use client';

import { useEffect, useRef, useState } from 'react';
import QuestionAnswerFields from './QuestionAnswerFields';
import MockQuestion, { MockOption } from './mock/MockQuestion';
import { questionType, storedAnswerText } from '@/lib/question-answers.mjs';
import { SYNC_OPTIONS, SYNC_VIEWS } from '@/lib/question-sync.mjs';
import QuestionLink from './QuestionLink';
import styles from './QuestionSync.module.css';

const labels = {
  text: 'Question wording', code: 'Code', optA: 'Option A', optB: 'Option B', optC: 'Option C', optD: 'Option D', optE: 'Option E',
  diagram: 'Diagrams', ext: 'Image format', syncedAssetSource: 'Image location', isCodeOptions: 'Code formatting for options',
  questionType: 'Question type', correctOptions: 'Correct options', acceptedOptionSets: 'Accepted option sets',
  natAnswer: 'Answer', natRange: 'Numerical range', acceptedNatRanges: 'Accepted numerical ranges',
  answerDisposition: 'Answer status', specialNote: 'Answer note', manualReview: 'Manual review',
};

function valueLabel(field, value) {
  if (value === null || value === '' || (Array.isArray(value) && !value.length)) return 'Empty';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (field === 'syncedAssetSource') return `${value.subject} / ${value.chapter}`;
  if (field === 'acceptedOptionSets') return value.map(set => set.join(', ')).join(' or ');
  if (field === 'acceptedNatRanges') return value.map(range => valueLabel('natRange', range)).join(' or ');
  if (field === 'natRange') return value.min === value.max ? String(value.min) : `${value.min} to ${value.max}`;
  if (field === 'answerDisposition') return { standard: 'Standard', 'none-correct': 'None correct', disputed: 'Disputed' }[value];
  if (Array.isArray(value)) return value.join(', ');
  return value;
}

async function requestSync(source, body) {
  const response = await fetch('/api/question-sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source, ...body }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'The question update could not be completed.'), { status: response.status });
  return data;
}

export function useQuestionSyncAccess() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      fetch('/api/auth/session', { cache: 'no-store' })
        .then(response => response.json()).then(data => {
          if (current) setAllowed(data.data?.canSyncQuestions === true);
        }).catch(() => {});
    }, 0);
    return () => { current = false; clearTimeout(timer); };
  }, []);
  return allowed;
}

export function QuestionSyncButton({ label, onClick, disabled }) {
  return <button className={styles.trigger} type="button" onClick={onClick} disabled={disabled}
    aria-label={`Update all copies of ${label}`}
    title={disabled ? 'Available after the loaded chapter saves' : undefined}>Update all copies</button>;
}

function SyncChanges({ preview }) {
  return <div className={styles.views}>
    <p className={styles.numbering}>Numbers use oldest-first order in Subjectwise and within each Topicwise subtopic.</p>
    {SYNC_VIEWS.map(([view, label]) => {
      const rows = preview.occurrences.filter(row => row.view === view);
      return <section className={styles.view} key={view} aria-labelledby={`sync-view-${view}`}>
        <h3 id={`sync-view-${view}`}>{label} <span>{rows.length || ''}</span></h3>
        {!rows.length && <p className={styles.muted}>No matching question in this view.</p>}
        {rows.map(row => <div className={styles.copy} key={row.id}>
          <div className={styles.copyHeading}>
            <QuestionLink href={row.href} label={`${row.number} ${row.title} in ${label}`}>
              <strong>{row.number}</strong> {row.title}
            </QuestionLink>
            {!row.changes.length && <span className={styles.muted}>Already matches</span>}
          </div>
          {row.changes.length > 0 && <details>
            <summary className={styles.changeCount}>{row.changes.length} {row.changes.length === 1 ? 'change' : 'changes'}</summary>
            <dl className={styles.differences}>{row.changes.map(field => <div key={field}>
              <dt>{labels[field]}</dt>
              <dd><span>Before</span><div>{valueLabel(field, row.before[field])}</div></dd>
              <dd><span>After</span><div>{valueLabel(field, preview.question[field])}</div></dd>
            </div>)}</dl>
          </details>}
        </div>)}
      </section>;
    })}
  </div>;
}

function SyncEditor({ question, onChange }) {
  function change(patch) {
    const next = { ...question, ...patch };
    const removed = SYNC_OPTIONS.filter(field => Object.hasOwn(patch, field) && !next[field].trim()).map(field => field.at(-1));
    if (next.correctOptions?.some(letter => removed.includes(letter))) {
      patch = { ...patch, correctOptions: next.correctOptions.filter(letter => !removed.includes(letter)) };
    }
    const typeChanged = next.questionType !== questionType(question);
    onChange({
      ...patch,
      ...((typeChanged || Object.hasOwn(patch, 'correctOptions')
        || next.acceptedOptionSets?.some(set => set.some(letter => removed.includes(letter)))) && { acceptedOptionSets: null }),
      ...((typeChanged || Object.hasOwn(patch, 'natAnswer') || Object.hasOwn(patch, 'natRange')) && { acceptedNatRanges: null }),
    });
  }
  return <div className={styles.fields}>
    <label>Question wording<textarea rows={5} maxLength={20000} value={question.text} onChange={event => change({ text: event.target.value })} /></label>
    {(question.code || question.text.includes('[CODE]')) && <label>Code<textarea rows={4} maxLength={20000}
      value={question.code} onChange={event => change({ code: event.target.value })} /></label>}
    <div className={styles.options}>{SYNC_OPTIONS.map(field => <label key={field}>{labels[field]}
      <textarea rows={2} maxLength={20000} value={question[field]} onChange={event => change({ [field]: event.target.value })} />
    </label>)}</div>
    <QuestionAnswerFields question={{ ...question, id: 'sync-question' }} autosave={false} onChange={change} />
    <label className={styles.checkbox}><input type="checkbox" checked={question.manualReview}
      onChange={event => change({ manualReview: event.target.checked })} /> Requires manual review</label>
  </div>;
}

export default function QuestionSyncDialog({ source, onClose, onApplied }) {
  const dialog = useRef(null);
  const requestRef = useRef(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState('preview');
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [reviewedDraft, setReviewedDraft] = useState(undefined);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const panel = dialog.current;
    panel.showModal();
    return () => { requestRef.current = null; panel.close(); };
  }, []);

  useEffect(() => {
    let current = true;
    // Development Strict Mode replays effects before the timer fires.
    const timer = setTimeout(() => {
      requestSync(source, { action: 'preview' }).then(data => {
        if (current) { setPreview(data); setBusy(''); }
      }, error => {
        if (current) { setError(error); setBusy(''); }
      });
    }, 0);
    return () => { current = false; clearTimeout(timer); };
  }, [source]);

  function close() {
    onClose();
    if (result) onApplied?.(result);
  }

  async function submit(action, changes) {
    if (busy || requestRef.current) return;
    const request = {};
    requestRef.current = request;
    setBusy(action);
    setError(null);
    try {
      const data = await requestSync(source, { action, draft: changes, ...(action === 'apply' && { token: preview.token }) });
      if (requestRef.current !== request) return;
      if (action === 'apply') setResult(data);
      else { setPreview(data); setReviewedDraft(changes); setDraft(null); setEditing(false); }
    } catch (error) {
      if (requestRef.current === request) setError(error);
    } finally {
      if (requestRef.current === request) { requestRef.current = null; setBusy(''); }
    }
  }

  const proposed = preview && { ...preview.question, key: preview.token, topicImages: true };
  const answer = proposed && storedAnswerText(proposed);
  const question = preview && { ...preview.question, ...draft };
  const locations = preview?.changedCount === 1 ? 'location' : 'locations';
  return <dialog ref={dialog} className={styles.dialog} aria-labelledby="question-sync-title" onCancel={event => {
    event.preventDefault();
    if (busy !== 'apply') close();
  }}>
    <header className={styles.header}>
      <div><h2 id="question-sync-title">{result ? 'Question updated' : 'Update all copies'}</h2>
        {preview && <p>{preview.heading}</p>}</div>
      <button type="button" className={styles.close} aria-label="Close question sync" disabled={busy === 'apply'} onClick={close}>×</button>
    </header>
    <div className={styles.body} aria-busy={Boolean(busy)}>
      {result ? <p className={styles.success} role="status">Updated {result.changedCount} {locations}.</p> : <>
        {busy === 'preview' && <p role="status">Finding copies and checking changes…</p>}
        {error && <p className={styles.error} role="alert">{error.message}</p>}
        {preview?.validationError && <p className={styles.error} role="alert">{preview.validationError}</p>}
        {proposed && (editing ? <SyncEditor question={question} onChange={patch => setDraft(previous => ({ ...previous, ...patch }))} /> : <>
          <section className={styles.proposed} aria-labelledby="sync-proposed">
            <div className={styles.proposedHeading}><h3 id="sync-proposed">Version to use</h3>
              <button type="button" className={styles.secondary} onClick={() => setEditing(true)} disabled={Boolean(busy)}>Edit version</button>
            </div>
            <MockQuestion key={proposed.key} question={proposed}>
              {SYNC_OPTIONS.some(field => proposed[field]) && <ul className={styles.previewOptions}>
                {SYNC_OPTIONS.filter(field => proposed[field]).map(field => <li key={field}>
                  <strong>{field.at(-1)}.</strong> <MockOption question={proposed} text={proposed[field]} />
                </li>)}</ul>}
            </MockQuestion>
            <p className={styles.answer}><strong>Answer</strong> {answer || 'Unrecorded'}</p>
          </section>
          <SyncChanges preview={preview} />
        </>)}
      </>}
    </div>
    <footer className={styles.footer}>
      {!result && preview && !editing && <p role="status">{preview.changedCount
        ? `${preview.changedCount} ${locations} will change`
        : 'All matched copies have this content'}</p>}
      <div>
        <button type="button" className={styles.secondary} onClick={close} disabled={busy === 'apply'}>{result ? 'Done' : 'Cancel'}</button>
        {!result && (editing
          ? <button type="button" className={styles.primary} disabled={Boolean(busy)} onClick={() => submit('preview', { ...reviewedDraft, ...draft })}>Preview changes</button>
          : error
            ? <button type="button" className={styles.primary} disabled={Boolean(busy)} onClick={() => submit('preview', reviewedDraft)}>Refresh preview</button>
            : <button type="button" className={styles.primary} disabled={Boolean(busy) || !preview?.changedCount || Boolean(preview?.validationError)}
              onClick={() => submit('apply', reviewedDraft)}>{busy === 'apply' ? 'Updating…' : 'Confirm update'}</button>)}
      </div>
    </footer>
  </dialog>;
}
