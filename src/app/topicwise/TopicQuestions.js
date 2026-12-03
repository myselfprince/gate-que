'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CN_SUBJECT, CN_TOPICS, CN_TOPIC_ORDER } from '@/lib/cn-topics.mjs';
import { SUBJECT_PDF_BUNDLE } from '@/lib/subject-questions.mjs';
import { QuestionCard } from '../subjectwiseallque/SubjectQuestions';
import common from '../subjectwiseallque/subject-questions.module.css';
import styles from './topicwise.module.css';

const endpoint = '/api/topic-questions';
const active = job => ['queued', 'running'].includes(job?.status);

async function requestJson(url, options) {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'The request failed. Try again.'), { status: response.status });
  return data;
}

export default function TopicQuestions() {
  const [topic, setTopic] = useState(CN_TOPICS[0].id);
  const [subtopic, setSubtopic] = useState('');
  const [order, setOrder] = useState('year-asc');
  const [answerKey, setAnswerKey] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const [exportError, setExportError] = useState(null);
  const [pending, setPending] = useState(false);
  const [job, setJob] = useState(null);
  const [pollError, setPollError] = useState('');
  const query = new URLSearchParams({ topic, subtopic, order }).toString();
  const current = result?.query === query && result.attempt === attempt ? result : null;
  const data = current?.data;
  const catalog = result?.data?.topics || result?.topics;
  const selected = catalog?.find(item => item.id === topic);
  const questions = data?.questions || [];
  const total = catalog?.reduce((sum, item) => sum + item.count, 0);
  const isRunning = active(job);
  const jobId = job?.id;

  useEffect(() => {
    const controller = new AbortController();
    requestJson(`${endpoint}?${query}`, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ query, attempt, data });
    }, error => {
      if (!controller.signal.aborted) setResult(previous => ({ query, attempt, error, topics: previous?.data?.topics || previous?.topics }));
    });
    return () => controller.abort();
  }, [query, attempt]);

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
  }

  async function startExport(all) {
    setPending(true);
    setExportError(null);
    try {
      const { job } = await requestJson(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: all ? 'all' : topic, subtopic: all ? '' : subtopic, order, revision: data.revision, includeAnswerKey: answerKey }),
      });
      setJob(job);
      setPollError('');
    } catch (error) { setExportError(error); }
    finally { setPending(false); }
  }

  const topics = catalog || CN_TOPICS;
  const heading = selected?.subtopics.find(item => item.id === subtopic)?.title || topics.find(item => item.id === topic)?.title;
  const download = `/api/pdf-jobs/${jobId}/download`;
  const bundle = job?.kind === SUBJECT_PDF_BUNDLE;
  const reload = () => { setExportError(null); setAttempt(count => count + 1); };

  return <main className={common.workspace}>
    <header className={common.hero}>
      <div><Link href="/" className={common.back}>← Creator workspace</Link><h1>Topic-wise PYQs</h1>
        <p>Computer Networks{total !== undefined && ` · ${total} questions across ${topics.length} chapters`}</p></div>
    </header>
    <div className={styles.layout}>
      <nav className={styles.chapters} aria-label="Computer Networks chapters">
        <h2>Chapters</h2>
        <ol>{topics.map((item, index) => <li key={item.id}>
          <button type="button" aria-current={item.id === topic ? 'true' : undefined} onClick={() => changeTopic(item.id)}>
            <span>{index + 1}.</span><span>{item.title}</span>{item.count !== undefined && <small>{item.count}</small>}
          </button>
        </li>)}</ol>
      </nav>
      <section className={styles.results} aria-labelledby="topic-title">
        <div className={styles.controls}>
          <h2 id="topic-title">{heading}</h2>
          <div className={styles.filters}>
            <label>Subtopic<select value={subtopic} onChange={event => setSubtopic(event.target.value)} disabled={!selected}>
              <option value="">All subtopics</option>
              {selected?.subtopics.map(item => <option key={item.id} value={item.id}>{item.title} ({item.count})</option>)}
            </select></label>
            <label>Sort by year<select value={order} onChange={event => setOrder(event.target.value)}>
              {Object.entries(CN_TOPIC_ORDER).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
          </div>
          <div className={styles.downloads}>
            <label className={styles.checkbox}><input type="checkbox" checked={answerKey} onChange={event => setAnswerKey(event.target.checked)} /> Include answer key</label>
            <div className={common.actions}>
              <button className={common.primary} type="button" disabled={!questions.length || pending || isRunning} onClick={() => startExport(false)}>
                {subtopic ? 'Build subtopic PDF' : 'Build chapter PDF'}
              </button>
              <button className={common.secondary} type="button" disabled={!data || !total || pending || isRunning} onClick={() => startExport(true)}>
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
        {!current && <p className={common.empty} role="status">Loading questions…</p>}
        {current?.error && <div className={common.problem} role="alert"><p>{current.error.message}</p>
          <button type="button" className={common.secondary} onClick={reload}>Retry</button></div>}
        {data && !questions.length && <p className={common.empty}>No saved questions for this subtopic.</p>}
        {questions.length > 0 && <div className={common.questions}>
          <p className={styles.note} role="status">{questions.length} {questions.length === 1 ? 'question' : 'questions'}</p>
          {questions.map((question, index) => <div className={styles.questionRow} key={question.id}>
            {(index === 0 || question.year !== questions[index - 1].year) && <h3 className={styles.year}>{question.year || 'Year unavailable'}</h3>}
            <QuestionCard question={{ ...question, subject: CN_SUBJECT, key: question.id }}
              topicLabel={selected?.subtopics.find(item => item.id === question.subtopic)?.title} />
          </div>)}
        </div>}
      </section>
    </div>
  </main>;
}
