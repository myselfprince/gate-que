'use client';

import { useEffect, useMemo, useState } from 'react';
import PdfLivePreview from '@/components/PdfLivePreview';
import PdfSettingsPanel from '@/components/PdfSettingsPanel';
import { DEFAULT_PDF_SETTINGS } from '@/lib/pdf-settings.mjs';
import { ALL_QUESTIONS_CHAPTER, DEFAULT_PDF_MULTIPLE, subjectExportRange, SUBJECT_PDF_BUNDLE, SUBJECT_QUESTION_ORDERS, subjectPdfPlan } from '@/lib/subject-questions.mjs';
import styles from './subject-questions.module.css';

const endpoint = '/api/subject-questions/export';
const running = job => job && ['queued', 'running'].includes(job.status);
const labels = { pdf: 'Build PDF', 'pdf-bundle': 'Build entire subject PDF', latex: 'Download LaTeX ZIP', json: 'Download JSON' };
const isPdf = format => format === 'pdf' || format === 'pdf-bundle';

async function responseError(response) {
  const data = await response.json().catch(() => ({}));
  const error = new Error(data.error || 'The export could not be completed. Try again.');
  error.status = response.status;
  return error;
}

function saveDownload(response) {
  const match = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/);
  return response.blob().then(file => {
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = match?.[1] || 'G4Gate-export';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

function PdfJob({ job, error, acting, onAction }) {
  const route = '/api/pdf-jobs/' + job.id + '/download';
  const bundle = job.kind === SUBJECT_PDF_BUNDLE;
  const orderLabel = SUBJECT_QUESTION_ORDERS[job.subjectQuestionOrder];
  const phase = { answers: 'Building answer key…', images: 'Rendering page images…',
    checking: 'Verifying PDF pages and links…', packaging: 'Packaging PDFs into a ZIP…' };
  return <div className={styles.job}>
    <div className={styles.jobHeading}>
      <strong>{bundle ? 'Entire subject · ' + job.partCount + (job.partCount === 1 ? ' PDF' : ' PDFs') : 'PDF'} · Q{job.subjectQuestionRange.first}–Q{job.subjectQuestionRange.last}{orderLabel && ` · ${orderLabel}`}</strong>
      <span role="status">{job.status === 'queued' ? 'Queued'
        : job.status === 'running' ? (bundle && job.currentPart && job.phase !== 'packaging' ? `Part ${job.currentPart} of ${job.partCount} · ` : '') +
          (phase[job.phase] || `${job.completed} of ${job.total} questions compiled`)
        : job.status === 'completed' ? `${job.report?.pages ?? job.total} pages ready` : job.error || job.status}
        {running(job) && job.cancelRequested && ' · Cancelling…'}</span>
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {running(job) && <div className={styles.actions}>
      <progress aria-label="PDF export progress" value={job.completed} max={job.total} />
      <button type="button" className={styles.secondary} disabled={acting || job.cancelRequested} onClick={() => onAction('cancel')}>Cancel {bundle ? 'bundle' : 'PDF'}</button>
    </div>}
    {['failed', 'cancelled'].includes(job.status) &&
      <button className={styles.secondary} type="button" disabled={acting} onClick={() => onAction('retry')}>Retry saved {bundle ? 'bundle' : 'PDF'}</button>}
    {job.status === 'completed' && <>
      <div className={styles.actions}>
        <a className={styles.primary} href={route}>{bundle ? 'Download all PDFs (ZIP)' : 'Download PDF'}</a>
        {job.report?.answerKeyPages && <a href={route + '?kind=answers'}>Answer-key PDF</a>}
        {job.report?.imagesAvailable && <a href={route + '?kind=images'}>Page images ZIP</a>}
        {!bundle && <a href={route + '?kind=zip'}>Parts ZIP</a>}<a href={route + '?kind=report'}>QA report</a>
      </div>
      {Boolean(job.report?.warnings?.length) && <details>
        <summary>{job.report.warnings.length} PDF warnings</summary>
        <ul>{job.report.warnings.map((warning, i) => <li key={i}>{warning.bundlePart ? `Part ${warning.bundlePart} · ` : ''}{warning.message}</li>)}</ul>
      </details>}
    </>}
  </div>;
}

export default function SubjectExport({ subject, view, stale, onReload }) {
  const { revision, order, total, exportLimit, bundleLimit = exportLimit, questions } = view;
  const [from, setFrom] = useState('1');
  const [to, setTo] = useState(String(Math.min(total, exportLimit, 50)));
  const [sourceMode, setSourceMode] = useState('editable');
  const [multiple, setMultiple] = useState(String(Math.min(DEFAULT_PDF_MULTIPLE, bundleLimit)));
  const [customSize, setCustomSize] = useState('');
  const [settings, setSettings] = useState(DEFAULT_PDF_SETTINGS);
  const [settingsValid, setSettingsValid] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(null);
  const [jobError, setJobError] = useState('');
  const [job, setJob] = useState(null);
  const [saved, setSaved] = useState([]);
  const [savedOpen, setSavedOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const jobId = job?.id;
  const active = Boolean(running(job));

  let range = null;
  try { range = subjectExportRange(Number(from), Number(to), total); } catch {}
  const rangeTooLarge = range && range.count > exportLimit;
  const split = { multiple: Number(multiple), ...(customSize !== '' && { customSize: Number(customSize) }) };
  let plan, splitError;
  try { plan = subjectPdfPlan(total, bundleLimit, split); }
  catch (error) { splitError = error.message; }
  const lastSize = plan?.parts.at(-1).count;
  const bundleSummary = plan && (plan.parts.length === 1
    ? `1 PDF · ${lastSize} questions`
    : `${plan.parts.length} PDFs · ${plan.partSize} questions per PDF${lastSize === plan.partSize ? '' : ` · final PDF ${lastSize} questions`}`);
  const canExport = format => {
    if (busy || stale || (isPdf(format) && active)) return false;
    if (format === 'pdf-bundle') return Boolean(plan && settingsValid);
    return Boolean(range && (format === 'json' || (settingsValid && !rangeTooLarge)));
  };
  const examples = useMemo(() => {
    const loaded = questions.filter(question => Number(question.exportNumber) >= Number(from) && Number(question.exportNumber) <= Number(to));
    if (loaded.length) return loaded.slice(0, 50);
    if (Number.isSafeInteger(Number(from)) && Number(from) >= 1 && Number(from) <= total) {
      return [{ id: from, exportNumber: from, assetChapter: ALL_QUESTIONS_CHAPTER, printedLabel: 'Q' + from, text: 'First question in the export range' }];
    }
    return [];
  }, [questions, from, to, total]);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const response = await fetch('/api/pdf-jobs/' + jobId, { cache: 'no-store', signal: controller.signal });
        if (!response.ok) throw await responseError(response);
        const data = await response.json();
        if (controller.signal.aborted) return;
        setJob(data.job);
        setJobError('');
        if (running(data.job)) timer = setTimeout(poll, 1600);
      } catch (error) {
        if (controller.signal.aborted) return;
        setJobError(error.message);
        timer = setTimeout(poll, 3500);
      }
    }
    timer = setTimeout(poll, 900);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [jobId, active]);

  function chooseRange(first, last) {
    setFrom(String(first));
    setTo(String(last));
    setError(null);
    setNotice('');
  }

  async function run(format) {
    if (!canExport(format)) return;
    const bundle = format === 'pdf-bundle';
    setBusy(format);
    setNotice('');
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ format, subject, revision, order, ...(bundle ? split : range), sourceMode, pdfSettings: settings }),
      });
      if (!response.ok) throw await responseError(response);
      if (isPdf(format)) {
        setJob((await response.json()).job);
        setJobError('');
      } else {
        await saveDownload(response);
        setNotice(`${format === 'json' ? 'JSON' : 'LaTeX'} download started for Q${range.first}–Q${range.last}.`);
      }
    } catch (error) { setError(error); }
    finally { setBusy(''); }
  }

  async function jobAction(action) {
    setBusy(action);
    setJobError('');
    try {
      const response = await fetch('/api/pdf-jobs/' + jobId, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
      });
      if (!response.ok) throw await responseError(response);
      setJob((await response.json()).job);
    } catch (error) { setJobError(error.message); }
    finally { setBusy(''); }
  }

  async function openSaved(open) {
    setSavedOpen(open);
    if (!open) return;
    try {
      const response = await fetch('/api/pdf-jobs?subjectQuestions=' + encodeURIComponent(subject), { cache: 'no-store' });
      if (!response.ok) throw await responseError(response);
      setSaved((await response.json()).jobs);
    } catch (error) { setJobError(error.message); }
  }

  const recent = [job, ...saved.filter(item => item.id !== job?.id)].filter(Boolean);

  return <section className={styles.export} aria-labelledby="subject-export-heading">
    <div className={styles.exportHeading}><h2 id="subject-export-heading">Export questions</h2>
      <p>Build PDF and LaTeX support up to {exportLimit} questions for one file. Build the entire subject to download multiple PDFs together.</p>
    </div>
    <div className={styles.rangeFields}>
      <label>From question<input type="number" min="1" max={total} step="1" value={from} onChange={event => setFrom(event.target.value)} /></label>
      <label>Through question<input type="number" min="1" max={total} step="1" value={to} onChange={event => setTo(event.target.value)} /></label>
      <label>Question version<select value={sourceMode} onChange={event => setSourceMode(event.target.value)}>
        <option value="editable">Current edited version</option><option value="verified">Reviewed source where available</option>
      </select></label>
    </div>
    <div className={styles.actions}>
      {[...new Set([Math.min(50, exportLimit, total), Math.min(exportLimit, total)])].map(last =>
        <button key={last} className={styles.secondary} type="button" onClick={() => chooseRange(1, last)}>1–{last}</button>)}
      {total > exportLimit && <button className={styles.secondary} type="button" onClick={() => chooseRange(1, total)}>Entire subject</button>}
      {range && range.last < total && !rangeTooLarge && <button className={styles.secondary} type="button"
        onClick={() => chooseRange(range.last + 1, Math.min(total, range.last + range.count))}>Next export range →</button>}
    </div>
    <details className={styles.design} onToggle={event => setPreviewOpen(event.currentTarget.open)}>
      <summary>PDF design & live preview</summary>
      <div className={styles.designer}>
        <PdfSettingsPanel settingKey="subject-pdf" settings={settings} onChange={setSettings} onValidityChange={setSettingsValid} />
        {previewOpen && !stale && <PdfLivePreview key={revision} active settingsValid={settingsValid} sourceMode={sourceMode}
          subjectRevision={revision} subjectOrder={order} payload={{ subject, chapter: ALL_QUESTIONS_CHAPTER, questions: examples, pdfSettings: settings }} />}
      </div>
    </details>
    <div className={styles.exportFooter}>
      <div className={styles.actions}>{Object.entries(labels).map(([format, label]) => <button type="button" key={format}
        className={format === 'pdf' ? styles.primary : format === 'pdf-bundle' ? styles.bundleAction : styles.secondary} onClick={() => run(format)}
        disabled={!canExport(format)}>
        {busy === format ? 'Preparing…' : label}
      </button>)}</div>
      <span className={styles.selection} aria-live="polite">{range ? `${range.count} selected · Q${range.first}–Q${range.last}` : `Enter a range from 1 to ${total}.`}</span>
    </div>
    {rangeTooLarge && <p className={styles.selection}>The selected range exceeds the {exportLimit}-question limit for one PDF or LaTeX export. Use <strong>Build entire subject PDF</strong> for the complete set.</p>}
    <fieldset className={styles.bundleSettings}>
      <legend>Entire subject split</legend>
      <div className={styles.bundleFields}>
        <label>Auto split multiple<input type="number" min="1" max={bundleLimit} step="1" value={multiple} disabled={customSize !== ''}
          onChange={event => setMultiple(event.target.value)} aria-describedby="subject-bundle-hint" /></label>
        <label>Questions per PDF (custom)<input type="number" min="1" max={bundleLimit} step="1" placeholder="Auto" value={customSize}
          onChange={event => setCustomSize(event.target.value)} aria-describedby="subject-bundle-hint" /></label>
      </div>
      <p id="subject-bundle-hint" className={styles.selection}>Leave the custom field blank for Auto. Auto groups questions in multiples of the chosen number, up to {bundleLimit} questions per PDF.</p>
      {splitError ? <p role="alert" className={styles.error}>{splitError}</p> : <p role="status" className={styles.bundleSummary}>{bundleSummary}</p>}
    </fieldset>
    {notice && <p role="status" className={styles.selection}>{notice}</p>}
    {error && <p role="alert" className={styles.error}>{error.message}
      {error.status === 409 && <button className={styles.secondary} type="button" onClick={onReload}>Reload subject</button>}
    </p>}
    {job && <PdfJob job={job} error={jobError} acting={Boolean(busy)} onAction={jobAction} />}
    <details className={styles.design} onToggle={event => openSaved(event.currentTarget.open)}>
      <summary>Saved PDFs for this subject</summary>
      {savedOpen && <div className={styles.saved}>
        {jobError && !job && <p role="alert" className={styles.error}>{jobError}</p>}
        <button type="button" className={styles.secondary} onClick={() => openSaved(true)}>Refresh saved PDFs</button>
        {recent.length > 0 && <label>Open an export<select value={job?.id || ''} onChange={event => {
          setJob(recent.find(item => item.id === event.target.value)); setJobError('');
        }}>
          <option value="">Choose an export</option>
          {recent.map(item => <option key={item.id} value={item.id}>
            {item.kind === SUBJECT_PDF_BUNDLE ? `Entire subject · ${item.partCount} PDFs · ` : ''}Q{item.subjectQuestionRange.first}–Q{item.subjectQuestionRange.last}
            {item.subjectQuestionOrder && ` · ${SUBJECT_QUESTION_ORDERS[item.subjectQuestionOrder]}`} · {item.status} · {new Date(item.createdAt).toLocaleString()}
          </option>)}
        </select></label>}
      </div>}
    </details>
  </section>;
}
