'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import QuestionLink from '@/components/QuestionLink';
import QuestionSyncDialog, { QuestionSyncButton, useQuestionSyncAccess } from '@/components/QuestionSync';
import { topicQuestionHref } from '@/lib/question-links.mjs';
import { SUBJECT_PDF_BUNDLE } from '@/lib/subject-questions.mjs';
import { topicAnswerStatus, topicAnswerText } from '@/lib/topic-question-edit.mjs';
import { DEFAULT_TOPIC_SUBJECT, GENERAL_SUBTOPIC, topicPathLabel, TOPIC_SUBJECTS, TOPIC_YEAR_ORDER, UNCATEGORIZED_TOPIC } from '@/lib/topic-subjects.mjs';
import { QuestionCard } from '../subjectwiseallque/SubjectQuestions';
import common from '../subjectwiseallque/subject-questions.module.css';
import TopicActionDialog from './TopicActionDialog';
import TopicHistory from './TopicHistory';
import TopicQuestionEditor from './TopicQuestionEditor';
import styles from './topicwise.module.css';

const endpoint = '/api/topic-questions';
const active = job => ['queued', 'running'].includes(job?.status);
const answerLabels = { answered: 'Answered', missing: 'Missing answer', review: 'Under review' };

async function requestJson(url, options) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'The request failed. Try again.'), { status: response.status });
  return data;
}

export default function TopicQuestions() {
  const canSync = useQuestionSyncAccess();
  const [syncSource, setSyncSource] = useState(null);
  const [subject, setSubject] = useState(DEFAULT_TOPIC_SUBJECT);
  const [topic, setTopic] = useState(TOPIC_SUBJECTS[DEFAULT_TOPIC_SUBJECT].topics[0].id);
  const [subtopic, setSubtopic] = useState('');
  const [order, setOrder] = useState('year-asc');
  const [answerKey, setAnswerKey] = useState(false);
  const [answerFilter, setAnswerFilter] = useState('all');
  const [editing, setEditing] = useState(null);
  const [operation, setOperation] = useState(null);
  const [placementPending, setPlacementPending] = useState(false);
  const [placementError, setPlacementError] = useState(null);
  const [dragging, setDragging] = useState(null);
  const [dragChapter, setDragChapter] = useState(null);
  const dragPointer = useRef(null);
  const dragLabel = useRef(null);
  const [saved, setSaved] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [exportError, setExportError] = useState(null);
  const [pending, setPending] = useState(false);
  const [job, setJob] = useState(null);
  const [pollError, setPollError] = useState('');
  const query = new URLSearchParams({ subject, topic, subtopic, order }).toString();
  const current = result?.query === query && result.attempt === attempt ? result : null;
  const data = current?.data;
  const catalog = result?.subject === subject ? result.data?.topics || result.topics : undefined;
  const selected = catalog?.find(item => item.id === topic);
  const allQuestions = data?.questions || [];
  const questions = answerFilter === 'all' ? allQuestions : allQuestions.filter(question => topicAnswerStatus(question) === answerFilter);
  const total = catalog?.reduce((sum, item) => sum + item.count, 0);
  const isRunning = active(job);
  const jobId = job?.id;

  useEffect(() => {
    const controller = new AbortController();
    requestJson(`${endpoint}?${query}`, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setResult({ query, subject, attempt, data });
      setTopic(data.selection.topic);
      setSubtopic(data.selection.subtopic);
    }, error => {
      if (!controller.signal.aborted) setResult(previous => ({
        query, subject, attempt, error,
        topics: previous?.subject === subject ? previous.data?.topics || previous.topics : undefined,
      }));
    });
    return () => controller.abort();
  }, [query, subject, attempt]);

  useEffect(() => {
    if (!isRunning) return;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const { job } = await requestJson(`/api/pdf-jobs/${jobId}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setJob(job);
        setPollError('');
        if (active(job)) timer = setTimeout(poll, 1300);
      } catch (error) {
        if (controller.signal.aborted) return;
        setPollError(error.message);
        timer = setTimeout(poll, 3200);
      }
    }
    timer = setTimeout(poll, 650);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [isRunning, jobId]);

  function changeTopic(id) {
    if (id === topic) return;
    setTopic(id);
    setSubtopic('');
    setSaved(null);
    setPlacementError(null);
  }

  function changeSubject(id) {
    setSubject(id);
    setTopic(TOPIC_SUBJECTS[id].topics[0].id);
    setSubtopic('');
    setExportError(null);
    setPlacementError(null);
    setSaved(null);
    setAnswerFilter('all');
  }

  function openDestination(target) {
    setTopic(target.topic);
    setSubtopic(target.subtopic);
    setAnswerFilter('all');
    setSaved(null);
  }

  async function applyPlacement({ action, question }, destination) {
    setPlacementError(null);
    setPlacementPending(true);
    try {
      const { changed, skipped, title, uncategorized } = await requestJson(`${endpoint}/placements`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject, topic, subtopic: question?.subtopic || subtopic, revision: data.revision,
          action, id: question?.id, destination }),
      });
      setOperation(null);
      if (changed || action === 'delete') {
        reload();
        if (!isRunning) setJob(null);
      }
      if (action === 'delete') {
        if (subtopic) setSubtopic('');
        else openDestination({ topic: UNCATEGORIZED_TOPIC, subtopic: '' });
        const count = uncategorized ? ` ${uncategorized} ${uncategorized === 1 ? 'question moved' : 'questions moved'} to Uncategorized.` : '';
        setSaved({ message: `Deleted ${title}.${count}`, target: uncategorized && subtopic ? { topic: UNCATEGORIZED_TOPIC, subtopic: '' } : null });
        return;
      }
      if (action === 'move' && changed) openDestination(destination);
      const target = topicPathLabel(chapters, `${destination.topic}/${destination.subtopic}`);
      const count = `${changed} ${changed === 1 ? 'question' : 'questions'}`;
      const duplicates = skipped ? ` ${skipped} already in the destination.` : '';
      const message = changed ? `${action === 'copy' ? 'Copied' : 'Moved'} ${count} to ${target}.${duplicates}`
        : skipped ? `All selected questions are already in ${target}.` : 'There are no questions to transfer.';
      setSaved({ message, target: action === 'copy' && changed ? destination : null });
    } finally { setPlacementPending(false); }
  }

  function endDrag() {
    clearTimeout(dragPointer.current?.hoverTimer);
    setDragging(null);
    setDragChapter(null);
  }

  function startDrag(event, question) {
    if (event.button !== 0 || placementPending) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragPointer.current = { question, x: event.clientX, y: event.clientY };
  }

  function dropTarget(event) {
    return document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-drop-chapter]');
  }

  function updateDrag(event) {
    const drag = dragPointer.current;
    if (!drag?.question || (!drag.active && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 7)) return;
    if (!drag.active) {
      drag.active = true;
      setDragging(drag.question);
    }
    dragLabel.current.style.transform = `translate(${event.clientX + 14}px, ${event.clientY + 14}px)`;
    const target = dropTarget(event);
    if (!target) {
      clearTimeout(drag.hoverTimer);
      drag.nextChapter = null;
      return;
    }
    const { dropChapter: id, dropSubtopic: subtopic } = target.dataset;
    const bounds = target.getBoundingClientRect();
    const left = Math.min(bounds.right + 8, window.innerWidth - 220);
    const top = Math.max(8, Math.min(bounds.top, window.innerHeight - 290));
    if (drag.openChapter === id) {
      clearTimeout(drag.hoverTimer);
      drag.nextChapter = null;
      setDragChapter(previous => previous?.subtopic === subtopic ? previous : { ...previous, subtopic });
    } else if (drag.nextChapter !== id) {
      clearTimeout(drag.hoverTimer);
      drag.nextChapter = id;
      const open = () => {
        drag.openChapter = id;
        drag.nextChapter = null;
        setDragChapter({ id, subtopic, left, top });
      };
      if (drag.openChapter) drag.hoverTimer = setTimeout(open, 140);
      else open();
    }
  }

  function dropQuestion(event) {
    const drag = dragPointer.current;
    if (!drag?.active) { dragPointer.current = null; return; }
    const target = dropTarget(event);
    endDrag();
    dragPointer.current = { suppressClick: true };
    if (!target || !data) return;
    const { dropChapter, dropSubtopic } = target.dataset;
    const chapter = catalog.find(item => item.id === dropChapter);
    const direct = chapter.subtopics.find(sub => sub.id === GENERAL_SUBTOPIC)?.id || (chapter.subtopics.length === 1 ? chapter.subtopics[0].id : null);
    const destination = dropSubtopic || direct;
    const { question } = drag;
    if (question.placements.includes(`${chapter.id}/${destination}`)) {
      setSaved({ message: `This question is already in ${topicPathLabel(chapters, `${chapter.id}/${destination}`)}.` });
    } else if (destination) applyPlacement({ action: 'copy', question }, { topic: chapter.id, subtopic: destination }).catch(setPlacementError);
    else setOperation({ action: 'copy', question, chapter: chapter.id });
  }

  async function saveQuestion(edit, form) {
    form.set('edit', JSON.stringify({ ...edit, id: editing.id, subject, topic, subtopic: editing.subtopic, revision: data.revision }));
    const target = await requestJson(endpoint, { method: 'PATCH', body: form });
    setEditing(null);
    if (!isRunning) setJob(null);
    reload();
    if (edit.action === 'move') {
      openDestination(target);
    }
    const message = edit.action === 'edit' ? 'Question saved.' : `${edit.action === 'copy' ? 'Copied' : 'Moved'} to ${target.title}.`;
    setSaved({ message, target: edit.action === 'copy' ? target : null });
  }

  async function startExport(all) {
    setPending(true);
    setExportError(null);
    try {
      const { job } = await requestJson(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject, topic: all ? 'all' : topic, subtopic: all ? '' : subtopic, order, revision: data.revision, includeAnswerKey: answerKey }),
      });
      setJob(job);
      setPollError('');
    } catch (error) { setExportError(error); }
    finally { setPending(false); }
  }

  const { label, topics: chapters } = TOPIC_SUBJECTS[subject];
  const topics = catalog || chapters.filter(item => item.id !== 'review');
  const heading = selected?.subtopics.find(item => item.id === subtopic)?.title || topics.find(item => item.id === topic)?.title;
  const download = `/api/pdf-jobs/${jobId}/download`;
  const bundle = job?.kind === SUBJECT_PDF_BUNDLE;
  const reload = () => { setExportError(null); setAttempt(count => count + 1); };
  const closeAndReload = () => { setEditing(null); setOperation(null); reload(); };

  return <main className={common.workspace}>
    <header className={common.hero}>
      <div><Link href="/" className={common.back}>← Creator workspace</Link><h1>Topic-wise PYQs</h1>
        <p>{label}{total !== undefined && ` · ${total} questions across ${topics.length} chapters`}</p></div>
    </header>
    <div className={styles.layout}>
      <nav className={styles.chapters} aria-label={`${label} chapters`} data-dragging={Boolean(dragging) || undefined}>
        <label className={styles.subject}>Subject<select value={subject} disabled={placementPending} onChange={event => changeSubject(event.target.value)}>
          {Object.entries(TOPIC_SUBJECTS).map(([id, { label }]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        <h2>Chapters</h2>
        {dragging && <p className={styles.dragHint} role="status">Drop on a chapter or one of its subtopics to copy {dragging.printedLabel}.</p>}
        <ol>{topics.map((item, index) => {
          const targets = Array.isArray(item.subtopics) ? item.subtopics : [];
          const dropOpen = Boolean(dragging && dragChapter?.id === item.id && targets.length);
          return <li key={item.id}>
            <button type="button" data-drop-chapter={targets.length ? item.id : undefined} data-drop-open={dropOpen || undefined}
              aria-current={item.id === topic ? 'true' : undefined} disabled={placementPending} onClick={() => changeTopic(item.id)}>
              <span>{index + 1}.</span><span>{item.title}</span>{item.count !== undefined && <small>{item.count}</small>}
            </button>
            {dropOpen && <ul className={styles.dropSubtopics} aria-label={`${item.title} copy destinations`} style={{ left: dragChapter.left, top: dragChapter.top }}>
              {targets.map(sub => <li key={sub.id} data-drop-chapter={item.id} data-drop-subtopic={sub.id}
                data-drop-selected={dragChapter.subtopic === sub.id || undefined}>
                {sub.title}{dragging.placements.includes(`${item.id}/${sub.id}`) && <small>Already here</small>}
              </li>)}
            </ul>}
          </li>;
        })}</ol>
      </nav>
      <section className={styles.results} aria-labelledby="topic-title">
        <div className={styles.controls}>
          <h2 id="topic-title">{heading}</h2>
          <div className={styles.filters}>
            <label>Subtopic<select value={subtopic} disabled={!selected || placementPending} onChange={event => {
              setSubtopic(event.target.value); setSaved(null); setPlacementError(null);
            }}>
              <option value="">All subtopics</option>
              {selected?.subtopics.map(item => <option key={item.id} value={item.id}>{item.title} ({item.count})</option>)}
            </select></label>
            <label>Sort by year<select value={order} disabled={placementPending} onChange={event => setOrder(event.target.value)}>
              {Object.entries(TOPIC_YEAR_ORDER).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Answer status<select value={answerFilter} onChange={event => setAnswerFilter(event.target.value)}>
              <option value="all">All questions</option>
              {Object.entries(answerLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          </div>
          <div className={`${styles.topicActions} ${common.actions}`} aria-label="Topic actions" role="group">
            <button type="button" className={common.secondary} disabled={!allQuestions.length || placementPending} onClick={() => setOperation({ action: 'move' })}>Move all questions</button>
            <button type="button" className={common.secondary} disabled={!allQuestions.length || placementPending} onClick={() => setOperation({ action: 'copy' })}>Copy all questions</button>
            {topic !== UNCATEGORIZED_TOPIC && <button type="button" className={styles.dangerButton} disabled={!data || placementPending}
              onClick={() => setOperation({ action: 'delete' })}>Delete {subtopic ? 'subtopic' : 'topic'}</button>}
            <a href="#topic-history-title">Action history ↓</a>
          </div>
          <div className={styles.downloads}>
            <label className={styles.checkbox}><input type="checkbox" checked={answerKey} onChange={event => setAnswerKey(event.target.checked)} /> Include answer key</label>
            <div className={common.actions}>
              <button className={common.primary} type="button" disabled={!allQuestions.length || pending || isRunning || placementPending} onClick={() => startExport(false)}>
                {subtopic ? 'Build subtopic PDF' : 'Build chapter PDF'}
              </button>
              <button className={common.secondary} type="button" disabled={!data || !total || pending || isRunning || placementPending} onClick={() => startExport(true)}>
                Build all chapters ZIP
              </button>
            </div>
          </div>
          {pending && <p className={styles.note} role="status">Preparing export…</p>}
          {exportError && <p role="alert" className={common.error}>{exportError.message}{exportError.status === 409 &&
            <> <button type="button" className={common.secondary} onClick={reload}>Reload questions</button></>}</p>}
          {job && <div className={common.job}>
            <div className={common.jobHeading}><strong>{job.chapter}</strong><span role="status">
              {job.status === 'queued' ? 'Queued' : isRunning ? `${job.completed} of ${job.total} questions compiled` :
                job.status === 'completed' ? 'Ready to download' : job.error || job.status}
            </span></div>
            {isRunning && <progress aria-label="Export progress" value={job.completed} max={job.total} />}
            {pollError && <p role="alert" className={common.error}>{pollError}</p>}
            {job.status === 'completed' && <div className={common.actions}>
              <a className={common.primary} href={download}>{bundle ? 'Download ZIP' : 'Download PDF'}</a>
              {!bundle && job.report?.answerKeyPages && <a href={`${download}?kind=answers`}>Download answer key</a>}
            </div>}
          </div>}
        </div>
        {saved && <div className={styles.saved} role="status">{saved.message}{saved.target && <button type="button" className={common.secondary}
          onClick={() => openDestination(saved.target)}>Open destination</button>}</div>}
        {placementError && <div className={common.problem} role="alert"><p>{placementError.message}</p>
          {placementError.status === 409 && <button type="button" className={common.secondary} onClick={() => { setPlacementError(null); reload(); }}>Reload questions</button>}</div>}
        {!current && <p className={common.empty} role="status">Loading questions…</p>}
        {current?.error && <div className={common.problem} role="alert"><p>{current.error.message}</p>
          <button type="button" className={common.secondary} onClick={reload}>Retry</button></div>}
        {data && !questions.length && <p className={common.empty}>{allQuestions.length ? 'No questions match this answer status.' : 'No saved questions for this selection.'}</p>}
        {questions.length > 0 && <div className={common.questions}>
          <p className={styles.note} role="status">{questions.length}{answerFilter !== 'all' && ` of ${allQuestions.length}`} {questions.length === 1 && answerFilter === 'all' ? 'question' : 'questions'}</p>
          {questions.map((question, index) => <div className={styles.questionRow} key={`${question.id}/${question.subtopic}`}>
            {(index === 0 || question.year !== questions[index - 1].year) && <h3 className={styles.year}>{question.year || 'Year unavailable'}</h3>}
            <QuestionCard question={{ ...question, subject, key: question.id, topicImages: true }} answerText={topicAnswerText(question)}
              topicLabel={selected?.subtopics.find(item => item.id === question.subtopic)?.title} actions={<div className={styles.cardActions}>
                <span className={styles.answerStatus} data-status={topicAnswerStatus(question)}>{answerLabels[topicAnswerStatus(question)]}</span>
                {question.topicQuestionId && <QuestionLink
                  href={topicQuestionHref({ subject, topic, subtopic: question.subtopic, id: question.topicQuestionId })}
                  label={`${question.printedLabel} in Topicwise`} />}
                <button type="button" className={styles.editButton} disabled={placementPending} aria-label={`Edit ${question.printedLabel}`} onClick={() => setEditing(question)}>Edit</button>
                {canSync && <QuestionSyncButton label={question.printedLabel}
                  onClick={() => setSyncSource({ kind: 'topic', subject, topic, subtopic: question.subtopic, id: question.id })} />}
                <button type="button" className={styles.dragHandle} disabled={placementPending}
                  aria-label={`Copy ${question.printedLabel} to another topic`} title="Drag onto a chapter or click to choose a destination"
                  onPointerDown={event => startDrag(event, question)} onPointerMove={updateDrag} onPointerUp={dropQuestion}
                  onLostPointerCapture={() => { if (dragPointer.current?.active) { endDrag(); dragPointer.current = null; } }} onClick={event => {
                    if (!event.detail || !dragPointer.current?.suppressClick) setOperation({ action: 'copy', question });
                    dragPointer.current = null;
                  }}><span aria-hidden="true">⠿</span> Copy</button>
              </div>} />
          </div>)}
        </div>}
      </section>
    </div>
    <div className={styles.dragLabel} ref={dragLabel} hidden={!dragging} aria-hidden="true">Copy {dragging?.printedLabel}</div>
    {result?.subject === subject && result.data && <TopicHistory key={`${subject}/${result.data.sequence}`} subject={subject} />}
    {editing && <TopicQuestionEditor question={editing} subject={subject} topic={topic} topics={catalog.map(item => ({ ...item,
      subtopics: Object.fromEntries(item.subtopics.map(sub => [sub.id, sub.title])),
    }))} onClose={() => setEditing(null)} onReload={closeAndReload} onSave={saveQuestion} />}
    {operation && <TopicActionDialog operation={operation} topic={topic} subtopic={subtopic} topics={catalog}
      heading={topicPathLabel(chapters, subtopic ? `${topic}/${subtopic}` : topic)}
      onClose={() => setOperation(null)} onReload={closeAndReload} onSubmit={applyPlacement} />}
    {syncSource && <QuestionSyncDialog source={syncSource} onClose={() => setSyncSource(null)} onApplied={() => {
      if (!isRunning) setJob(null);
      reload();
      setSaved({ message: 'Question copies updated.' });
    }} />}
  </main>;
}
