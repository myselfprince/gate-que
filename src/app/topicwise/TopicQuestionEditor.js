'use client';

import { useEffect, useRef, useState } from 'react';
import QuestionAnswerFields from '@/components/QuestionAnswerFields';
import { questionType } from '@/lib/question-answers.mjs';
import { applyTopicFields, changeTopicDiagram, TOPIC_IMAGE_MAX_BYTES, TOPIC_IMAGE_MAX_FILES, TOPIC_UPLOAD_PATTERN, topicAnswerText, topicImageNames } from '@/lib/topic-question-edit.mjs';
import { QuestionCard } from '../subjectwiseallque/SubjectQuestions';
import common from '../subjectwiseallque/subject-questions.module.css';
import styles from './topicwise.module.css';

const imageTypes = 'image/png,image/jpeg,image/webp,image/gif';

function TextField({ label, name, value, onChange, rows, type = 'text', maxLength = 20000 }) {
  const props = { value: value ?? '', maxLength, onChange: event => onChange({ [name]: event.target.value }) };
  return <label className={styles.field}>{label}{rows ? <textarea {...props} rows={rows} /> : <input {...props} type={type} />}</label>;
}

export default function TopicQuestionEditor({ question, subject, topic, topics, onClose, onReload, onSave }) {
  const dialog = useRef(null);
  const uploads = useRef(new Map());
  const nextUpload = useRef(0);
  const [fields, setFields] = useState({});
  const [preview, setPreview] = useState({ fields, urls: {}, names: {}, sequence: 0 });
  const [action, setAction] = useState('edit');
  const [chapter, setChapter] = useState(topic);
  const [subtopic, setSubtopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [mobilePreview, setMobilePreview] = useState(false);
  const draft = applyTopicFields(question, fields);
  const images = topicImageNames(draft);
  const choices = Object.entries(topics.find(item => item.id === chapter).subtopics);
  const showDestination = action !== 'edit';
  const previewTopic = (showDestination && choices.find(([id]) => id === subtopic)?.[1]) || topics.find(item => item.id === topic).subtopics[question.subtopic];
  const live = { ...applyTopicFields(question, preview.fields), subject, topicImages: true, previewImageUrls: preview.urls,
    key: `${question.id}-preview-${preview.sequence}` };

  useEffect(() => {
    const panel = dialog.current;
    const files = uploads.current;
    panel.showModal();
    return () => {
      panel.close();
      for (const { url } of files.values()) URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setPreview(previous => ({ fields,
      urls: Object.fromEntries([...uploads.current].map(([name, item]) => [name, item.url])),
      names: Object.fromEntries([...uploads.current].map(([name, item]) => [name, item.file.name])),
      sequence: previous.sequence + 1,
    })), 160);
    return () => clearTimeout(timer);
  }, [fields]);

  function change(patch) {
    setError(previous => previous?.status === 409 ? previous : null);
    const updates = { ...patch };
    const clean = applyTopicFields(draft, patch);
    const typeChanged = Object.hasOwn(patch, 'questionType') && patch.questionType !== questionType(draft);
    const optionsRemoved = ['A', 'B', 'C', 'D', 'E'].filter(letter => Object.hasOwn(patch, 'opt' + letter) && !clean['opt' + letter]?.trim());
    if (optionsRemoved.some(letter => clean.correctOptions?.includes(letter))) {
      updates.correctOptions = clean.correctOptions.filter(letter => !optionsRemoved.includes(letter));
    }
    if (typeChanged || Object.hasOwn(updates, 'correctOptions') || clean.acceptedOptionSets?.some(set => set.some(letter => optionsRemoved.includes(letter)))) updates.acceptedOptionSets = null;
    if (typeChanged || Object.hasOwn(patch, 'natAnswer') || Object.hasOwn(patch, 'natRange')) updates.acceptedNatRanges = null;
    if (typeChanged || (Object.hasOwn(patch, 'natAnswer') && questionType(draft) === 'SUBJECTIVE')) updates.answer = '';
    if (typeChanged) updates.referenceAnswer = '';
    setFields(previous => ({ ...previous, ...updates }));
  }

  function removeUpload(name) {
    if (!uploads.current.has(name)) return;
    URL.revokeObjectURL(uploads.current.get(name).url);
    uploads.current.delete(name);
  }

  function addImages(event, index) {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length) return;
    const replaced = images[index];
    const count = uploads.current.size - Number(uploads.current.has(replaced));
    if (count + files.length > TOPIC_IMAGE_MAX_FILES || files.some(file => !file.size || file.size > TOPIC_IMAGE_MAX_BYTES)) {
      setError(new Error('Choose up to four new images per save, each up to 2 MB.'));
      return;
    }
    const names = files.map(file => {
      const name = `pending-topic-image-${++nextUpload.current}`;
      uploads.current.set(name, { file, url: URL.createObjectURL(file) });
      return name;
    });
    if (index === undefined) change({ diagram: [...images, ...names].join(', ') });
    else {
      removeUpload(replaced);
      change(changeTopicDiagram(draft, index, names[0]));
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    for (const [name, { file }] of uploads.current) form.set(name, file);
    try { await onSave({ fields, action, destination: { topic: chapter, subtopic } }, form); }
    catch (error) { setError(error); setBusy(false); }
  }

  const answerDraft = !draft.natAnswer && draft.answer && questionType(draft) === 'SUBJECTIVE' ? { ...draft, natAnswer: draft.answer } : draft;
  const canSave = showDestination ? Boolean(subtopic) : Object.keys(fields).length > 0;

  return <dialog ref={dialog} className={styles.editorDialog} aria-labelledby="topic-edit-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form className={styles.editorForm} data-pane={mobilePreview ? 'preview' : 'fields'} onSubmit={submit}>
      <header className={styles.editorHeader}>
        <h2 id="topic-edit-title">Edit {question.printedLabel}</h2>
        <div className={styles.mobileSwitch} aria-label="Editor view" role="group">
          <button type="button" aria-pressed={!mobilePreview} onClick={() => setMobilePreview(false)}>Edit fields</button>
          <button type="button" aria-pressed={mobilePreview} onClick={() => setMobilePreview(true)}>Live preview</button>
        </div>
      </header>
      <div className={styles.editorBody}>
        <fieldset className={styles.editFields} disabled={busy}>
          <div className={styles.destination}>
            <label className={styles.field}>Topic placement<select value={action} onChange={event => { setAction(event.target.value); setError(previous => previous?.status === 409 ? previous : null); }}>
              <option value="edit">Keep current placement</option><option value="move">Move to another subtopic</option><option value="copy">Copy to another subtopic</option>
            </select></label>
            {showDestination && <>
              <label className={styles.field}>Destination chapter<select value={chapter} onChange={event => { setChapter(event.target.value); setSubtopic(''); }}>
                {topics.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
              </select></label>
              <label className={styles.field}>Destination subtopic<select value={subtopic} onChange={event => setSubtopic(event.target.value)} required>
                <option value="">Choose a subtopic</option>{choices.map(([id, name]) => <option value={id} key={id} disabled={question.placements.includes(`${chapter}/${id}`)}>{name}</option>)}
              </select></label>
              {action === 'copy' && <small>Copies share the question and its answer across subtopics.</small>}
            </>}
          </div>
          <TextField label="Question text" name="text" value={draft.text} onChange={change} rows={5} />
          <TextField label="Code snippet" name="code" value={draft.code} onChange={change} rows={3} />
          <TextField label="Marks" name="marks" value={draft.marks} onChange={change} maxLength={8} />
          <section aria-label="Diagrams" className={styles.diagrams}>
            {images.map((name, index) => <div key={`${name}-${index}`} className={styles.diagramRow}>
              <span>{(Object.hasOwn(preview.names, name) && preview.names[name]) || (TOPIC_UPLOAD_PATTERN.test(name) ? `Uploaded image ${index + 1}` : name)}</span>
              <label className={styles.fileButton}>Replace<input aria-label={`Replace image ${index + 1}`} type="file" accept={imageTypes} onChange={event => addImages(event, index)} /></label>
              <button type="button" className={common.secondary} aria-label={`Remove image ${index + 1}`} onClick={() => {
                if (images.filter(image => image === name).length === 1) removeUpload(name);
                change(changeTopicDiagram(draft, index, ''));
              }}>Remove</button>
            </div>)}
            <label className={styles.fileButton}>Add images<input aria-label="Add images" type="file" accept={imageTypes} multiple onChange={event => addImages(event)} /></label>
            {images.length > 0 && <small>Use [IMG_1], [IMG_2] and so on to place diagrams inside the text.</small>}
          </section>
          <div className={styles.optionFields}>
            {(draft.optE !== undefined ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D']).map(letter =>
              <TextField key={letter} label={`Option ${letter}`} name={`opt${letter}`} value={draft[`opt${letter}`]} onChange={change} rows={2} />)}
          </div>
          <label className={styles.checkbox}><input type="checkbox" checked={Boolean(draft.isCodeOptions)} onChange={event => change({ isCodeOptions: event.target.checked })} /> Format options as code</label>
          <QuestionAnswerFields question={answerDraft} onChange={change} autosave={false} />
          {questionType(draft) === 'SUBJECTIVE' && <TextField label="Worked answer" name="referenceAnswer" value={draft.referenceAnswer} onChange={change} rows={4} />}
          <TextField label="Video solution URL" name="solutionUrl" value={draft.solutionUrl} onChange={change} type="url" maxLength={2000} />
          <TextField label="GATE Overflow URL" name="gateOverflowUrl" value={draft.gateOverflowUrl} onChange={change} type="url" maxLength={2000} />
        </fieldset>
        <aside className={styles.livePreview}>
          <h3>Live preview</h3>
          <QuestionCard question={live} topicLabel={previewTopic} answerText={topicAnswerText(live)} preview />
          {live.referenceAnswer && topicAnswerText(live) !== live.referenceAnswer && <details className={styles.workedAnswer}><summary>Worked answer</summary><p>{live.referenceAnswer}</p></details>}
        </aside>
      </div>
      <footer className={styles.editorFooter}>
        {error && <p className={common.error} role="alert">{error.message}</p>}
        <div className={common.actions}>
          <button type="submit" className={`${common.primary} ${styles.saveEdit}`} disabled={busy || !canSave || error?.status === 409}>
            {busy ? 'Saving…' : action === 'copy' ? 'Save & copy' : action === 'move' ? 'Save & move' : 'Save changes'}
          </button>
          {error?.status === 409 && <button type="button" className={common.secondary} onClick={onReload}>Reload questions</button>}
          <button type="button" className={common.secondary} disabled={busy} onClick={onClose}>Cancel</button>
        </div>
      </footer>
    </form>
  </dialog>;
}
