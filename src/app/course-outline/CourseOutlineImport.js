'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { addedOutlineCounts, formatCourseOutline, MAX_COURSE_HTML_BYTES } from '@/lib/course-outline.mjs';
import { buildTopicwisePyqPrompt, madeEasyChapterSource } from '@/lib/course-outline-pyq-prompt.mjs';
import shared from '../subjectwiseallque/subject-questions.module.css';
import styles from './course-outline.module.css';

const endpoint = '/api/course-outline';
const nameOf = subject => subject.replace(/^\d+\.\s*/, '');
const countLabel = ({ chapters, topics }) => `${chapters} ${chapters === 1 ? 'chapter' : 'chapters'} · ${topics} ${topics === 1 ? 'topic' : 'topics'}`;

async function request(url, options) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed. Try again.');
  return data;
}

function Outline({ chapters }) {
  return <ol className={styles.outline}>{chapters.map(chapter => <li key={chapter.title}>
    <details open>
      <summary>{chapter.title} <span>{chapter.topics.length}</span></summary>
      <ul>{chapter.topics.map(topic => <li key={topic.title}>{topic.title}</li>)}</ul>
    </details>
  </li>)}</ol>;
}

function Changes({ changes }) {
  return <ul className={styles.changes}>{changes.map(chapter => <li key={chapter.title}>
    <strong>{chapter.title}</strong>
    <span>{chapter.status === 'added' ? 'Chapter added' : chapter.status === 'updated' ? 'Chapter updated' : 'Topics updated'}</span>
    {chapter.previousTitle && <small>Previously {chapter.previousTitle}</small>}
    {chapter.topics.length > 0 && <ul>{chapter.topics.map(topic => <li key={topic.title}>
      {topic.title} <span>{topic.status === 'added' ? 'Added' : 'Updated'}</span>
      {topic.previousTitle && <small>Previously {topic.previousTitle}</small>}
    </li>)}</ul>}
  </li>)}</ul>;
}

function SavedOutline({ result, headingRef }) {
  const [feedback, setFeedback] = useState(null);
  const currentFeedback = feedback?.result === result ? feedback : null;
  const subject = nameOf(result.subject);
  const hasChapters = Boolean(result.chapters?.length);
  const madeEasy = hasChapters ? madeEasyChapterSource(result.subject) : undefined;

  async function copy(kind) {
    const text = kind === 'prompt' ? buildTopicwisePyqPrompt(result.subject, result.chapters, window.location.origin)
      : formatCourseOutline(subject, result.chapters);
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ result, kind, copied: true });
    } catch {
      setFeedback({ result, kind, copied: false, text });
    }
  }

  return <div className={styles.selection}>
    <div className={styles.sectionHead}>
      <div>
        <h3 ref={headingRef} tabIndex={-1}>{subject}</h3>
        <p role="status">{result.status === 'created' ? 'Chapters and topics successfully saved to MongoDB.'
          : result.status === 'updated' ? 'The changes below were successfully saved to MongoDB.'
          : result.status === 'unchanged' ? 'This subject and these topics are already saved.'
          : result.status === 'empty' ? 'No saved outline for this subject.' : 'Saved outline'}</p>
        {result.counts && <p>{countLabel(result.counts)} saved</p>}
      </div>
      {hasChapters && <div className={shared.actions}>
        <button type="button" className={shared.primary} onClick={() => copy('outline')}>Copy all topics</button>
        <button type="button" className={shared.secondary} onClick={() => copy('prompt')}>Copy prompt to add topic wise PYQ</button>
      </div>}
    </div>
    {currentFeedback && (currentFeedback.copied
      ? <p className={styles.note} role="status">{currentFeedback.kind === 'prompt' ? 'PYQ prompt copied.' : 'All topics copied.'}</p>
      : <label className={styles.copyText}>
        Clipboard unavailable. Select and copy the {currentFeedback.kind} below.
        <textarea readOnly rows={6} value={currentFeedback.text} onFocus={event => event.currentTarget.select()} />
      </label>)}
    {Boolean(result.changes?.length) && <Changes changes={result.changes} />}
    {result.chapters && <details className={styles.saved} open={!result.status}>
      <summary>Full saved outline</summary><Outline chapters={result.chapters} />
    </details>}
    {madeEasy && <details className={styles.saved}>
      <summary>MadeEasy chapter PDFs</summary>
      <ul className={styles.madeEasyChapters}>{madeEasy.files.map(({ filename }) => <li key={filename}>{filename}</li>)}</ul>
    </details>}
  </div>;
}

export default function CourseOutlineImport() {
  const [subjects, setSubjects] = useState(null);
  const [savedOutlines, setSavedOutlines] = useState(null);
  const [subjectError, setSubjectError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [subject, setSubject] = useState('');
  const [html, setHtml] = useState('');
  const [fileName, setFileName] = useState('');
  const [includeLegacy, setIncludeLegacy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [lastImport, setLastImport] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [savedError, setSavedError] = useState('');
  const fileInput = useRef(null);
  const savedHeading = useRef(null);

  const totals = savedOutlines?.reduce((total, { counts }) => ({
    chapters: total.chapters + counts.chapters, topics: total.topics + counts.topics,
  }), { chapters: 0, topics: 0 });
  const savedSubjects = new Set(savedOutlines?.map(row => row.subject));
  const pendingSubjects = subjects?.filter(name => !savedSubjects.has(name));

  useEffect(() => {
    const controller = new AbortController();
    request(endpoint, { signal: controller.signal }).then(({ subjects, savedOutlines }) => {
      if (controller.signal.aborted) return;
      setSubjects(subjects);
      setSavedOutlines(savedOutlines);
      setSubjectError('');
    }, error => { if (!controller.signal.aborted) setSubjectError(error.message); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (result || savedError) savedHeading.current?.focus();
  }, [result, savedError]);

  function clearPreview() {
    setPreview(null);
    setError('');
  }

  async function loadFile(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    if (file.size > MAX_COURSE_HTML_BYTES) { input.value = ''; setError('Choose an HTML file of 8 MB or smaller.'); return; }
    setBusy('file');
    try {
      const text = await file.text();
      clearPreview();
      setHtml(text);
      setFileName(file.name);
    } catch { input.value = ''; setError('The file could not be read. Paste the course HTML or choose another file.'); }
    finally { setBusy(''); }
  }

  async function run(action, selectedSubject = subject) {
    setBusy(action);
    setError('');
    setSavedError('');
    try {
      if (action === 'saved') {
        setResult(null);
        const { outline } = await request(`${endpoint}?${new URLSearchParams({ subject: selectedSubject })}`);
        setResult(outline || { status: 'empty', subject: selectedSubject });
      } else {
        const data = await request(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, subject, html, includeLegacy }) });
        if (action === 'preview') setPreview(data);
        else {
          setPreview(null);
          setResult(data);
          setLastImport({ subject: data.subject, counts: addedOutlineCounts(data.changes) });
          setAttempt(value => value + 1);
        }
      }
    } catch (error) {
      if (action === 'saved') setSavedError(error.message);
      else setError(error.message);
    }
    finally { setBusy(''); }
  }

  return <main className={shared.workspace}>
    <header className={shared.hero}>
      <div>
        <Link href="/" className={shared.back}>← Creator workspace</Link>
        <h1>Import course outline</h1>
        <p>Extract chapters and lesson topics from course HTML, then save them by subject.</p>
      </div>
    </header>
    <section className={styles.panel} aria-labelledby="saved-outlines">
      <div className={styles.sectionHead}>
        <div>
          <h2 id="saved-outlines">Saved subjects</h2>
          {totals && <p>{savedOutlines.length} {savedOutlines.length === 1 ? 'subject' : 'subjects'} · {countLabel(totals)} saved</p>}
          {lastImport && <p>Last import · {nameOf(lastImport.subject)} · {countLabel(lastImport.counts)} added</p>}
        </div>
      </div>
      {subjectError ? <p className={shared.error} role="alert">{subjectError} <button type="button" className={shared.secondary}
        onClick={() => setAttempt(value => value + 1)}>Retry</button></p>
        : !savedOutlines ? <p className={styles.note} role="status">Loading saved subjects…</p>
        : !savedOutlines.length && <p className={styles.note}>No saved outlines yet.</p>}
      {savedOutlines?.length > 0 && <ul className={styles.subjectCards}>{savedOutlines.map(row => <li key={row.subject}>
        <button type="button" aria-pressed={result?.subject === row.subject} aria-controls="saved-subject-outline" disabled={Boolean(busy)}
          onClick={() => run('saved', row.subject)}>
          <strong>{nameOf(row.subject)}</strong><span>{countLabel(row.counts)}</span>
        </button>
      </li>)}</ul>}
      {pendingSubjects && <section className={styles.pending} aria-labelledby="pending-subjects">
        <h3 id="pending-subjects" aria-live="polite">Pending subjects ({pendingSubjects.length})</h3>
        {pendingSubjects.length > 0
          ? <ul>{pendingSubjects.map(name => <li key={name}>{nameOf(name)}</li>)}</ul>
          : <p className={styles.note}>Every workspace subject has a saved outline.</p>}
      </section>}
      <div id="saved-subject-outline" aria-busy={busy === 'saved'}>
        {busy === 'saved' && <p className={styles.note} role="status">Loading saved outline…</p>}
        {savedError && <p ref={savedHeading} tabIndex={-1} role="alert" className={shared.error}>{savedError}</p>}
        {result && <SavedOutline result={result} headingRef={savedHeading} />}
      </div>
    </section>
    <section className={styles.panel} aria-label="Course HTML source" aria-busy={Boolean(busy)}>
      <fieldset className={styles.fields} disabled={Boolean(busy)}>
        <div className={styles.sourceRow}>
          <label>Subject<select value={subject} disabled={!subjects} onChange={event => { setSubject(event.target.value); clearPreview(); }}>
            <option value="">{subjects ? 'Choose a subject' : subjectError ? 'Subjects unavailable' : 'Loading subjects…'}</option>
            {subjects?.map(value => <option value={value} key={value}>{nameOf(value)}</option>)}
          </select></label>
          <label>Upload HTML file<input ref={fileInput} type="file" accept=".html,.htm,.txt,text/html,text/plain" onChange={loadFile} /></label>
        </div>
        <label>{fileName ? 'Course HTML from ' + fileName : 'Paste course HTML'}
          <textarea value={html} onChange={event => {
            setHtml(event.target.value);
            if (fileName) { fileInput.current.value = ''; setFileName(''); }
            clearPreview();
          }}
            placeholder="Paste the copied course outline HTML here" rows={8} spellCheck={false} />
        </label>
        <label className={styles.checkbox}><input type="checkbox" checked={includeLegacy}
          onChange={event => { setIncludeLegacy(event.target.checked); clearPreview(); }} /> Include old modules</label>
      </fieldset>
      <div className={shared.actions}>
        <button type="button" className={shared.primary} disabled={!subject || !html.trim() || Boolean(busy)} onClick={() => run('preview')}>
          {busy === 'preview' ? 'Extracting…' : 'Extract chapters and topics'}
        </button>
        <button type="button" className={shared.secondary} disabled={!subject || Boolean(busy)} onClick={() => run('saved')}>
          {busy === 'saved' ? 'Loading…' : 'View saved outline'}
        </button>
      </div>
      {error && <p role="alert" className={shared.error}>{error}</p>}
    </section>

    {preview && <section className={styles.panel} aria-labelledby="outline-preview">
      <div className={styles.sectionHead}>
        <div><h2 id="outline-preview">Extracted outline</h2><p>{nameOf(subject)} · {countLabel(preview.counts)}</p></div>
        <button type="button" className={shared.primary} disabled={Boolean(busy)} onClick={() => run('save')}>
          {busy === 'save' ? 'Saving…' : 'Save to MongoDB'}
        </button>
      </div>
      {preview.skippedLegacyChapters > 0 && <p className={styles.note}>{preview.skippedLegacyChapters} old {preview.skippedLegacyChapters === 1 ? 'module skipped' : 'modules skipped'}. Enable Include old modules to add them.</p>}
      <Outline chapters={preview.chapters} />
    </section>}

  </main>;
}
