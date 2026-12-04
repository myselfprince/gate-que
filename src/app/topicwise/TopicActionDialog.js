'use client';

import { useEffect, useRef, useState } from 'react';
import common from '../subjectwiseallque/subject-questions.module.css';
import styles from './topicwise.module.css';

export default function TopicActionDialog({ operation, topics, topic, subtopic, heading, onClose, onReload, onSubmit }) {
  const dialog = useRef(null);
  const [destination, setDestination] = useState(operation.chapter || '');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const { action, question } = operation;
  const deleting = action === 'delete';
  const verb = action === 'copy' ? 'Copy' : 'Move';
  const sourceSubtopic = question?.subtopic || subtopic;
  const choices = topics.filter(item => item.subtopics.length && (sourceSubtopic || item.id !== topic));
  const subtopics = choices.find(item => item.id === destination)?.subtopics || [];

  useEffect(() => {
    const panel = dialog.current;
    panel.showModal();
    return () => panel.close();
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await onSubmit(operation, deleting ? undefined : { topic: destination, subtopic: target }); }
    catch (error) { setError(error); setBusy(false); }
  }

  return <dialog className={`${styles.editorDialog} ${styles.topicDialog}`} ref={dialog} aria-labelledby="topic-action-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form onSubmit={submit}>
      <header className={styles.editorHeader}>
        <h2 id="topic-action-title">{deleting ? `Delete ${subtopic ? 'subtopic' : 'topic'}` : `${verb} ${question ? question.printedLabel : 'all questions'}`}</h2>
      </header>
      <div className={styles.topicDialogBody}>
        {deleting ? <>
          <p>Delete <strong>{heading}</strong>{!subtopic && ' and its subtopics'}?</p>
          <p>Questions with another placement stay in their other topics. Questions with no other placement move to <strong>Uncategorized</strong>.</p>
        </> : <>
          <p>{question ? `Copy ${question.printedLabel}` : <>{verb} every question in <strong>{heading}</strong></>}. Questions already in the destination appear there once.</p>
          <label className={styles.field}>Destination chapter<select value={destination} disabled={busy} onChange={event => { setDestination(event.target.value); setTarget(''); }} required>
            <option value="">Choose a chapter</option>
            {choices.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select></label>
          <label className={styles.field}>Destination subtopic<select value={target} disabled={busy || !destination} onChange={event => setTarget(event.target.value)} required>
            <option value="">Choose a subtopic</option>
            {subtopics.map(item => <option key={item.id} value={item.id} disabled={(destination === topic && item.id === sourceSubtopic)
              || question?.placements.includes(`${destination}/${item.id}`)}>{item.title}</option>)}
          </select></label>
        </>}
      </div>
      <footer className={styles.editorFooter}>
        {error && <p className={common.error} role="alert">{error.message}</p>}
        <div className={common.actions}>
          <button type="submit" className={deleting ? styles.dangerButton : common.primary} disabled={busy || error?.status === 409 || (!deleting && !target)}>
            {busy ? 'Saving…' : deleting ? `Delete ${subtopic ? 'subtopic' : 'topic'}` : `${verb} ${question ? 'question' : 'questions'}`}
          </button>
          {error?.status === 409 && <button type="button" className={common.secondary} onClick={onReload}>Reload questions</button>}
          <button type="button" className={common.secondary} disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </footer>
    </form>
  </dialog>;
}
