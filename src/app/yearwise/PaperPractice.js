'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import QuestionLink from '@/components/QuestionLink';
import { QuestionSyncButton } from '@/components/QuestionSync';
import MockQuestion, { MockOption } from '@/components/mock/MockQuestion';
import { normalizeGateOverflowUrl } from '@/lib/solution-links.mjs';
import { gradeAttempt } from '@/lib/gatemock.mjs';
import { correctYearwiseOption, questionLabel, yearwiseAnswerLabel, yearwiseHref, yearwiseQuestionIndex } from '@/lib/yearwise.mjs';
import styles from './yearwise.module.css';

const empty = { index: 0, responses: {}, checked: {} };
const hasResponse = value => Array.isArray(value) ? value.length > 0 : typeof value === 'string' && value.trim() !== '';
const feedback = { correct: 'Correct', wrong: 'Try again', awarded: 'Marks awarded', ungraded: 'Review the answer' };

function PaperAnswer({ question, result }) {
  const explanation = question.answerStatus === 'edited' && question.questionType === 'SUBJECTIVE'
    ? question.answer : question.referenceAnswer;
  const links = [...new Set([question.gateOverflowUrl, ...(question.referenceLinks ?? [])].flatMap(url => {
    try { return normalizeGateOverflowUrl(url || '') || []; }
    catch { return []; }
  }))];
  return <section className={styles.answer} aria-label="Answer and explanation">
    {result && <p role="status" className={result === 'wrong' ? styles.wrong : styles.feedback}>{feedback[result]}</p>}
    <div className={styles.answerLine}>
      <strong>{yearwiseAnswerLabel(question)}</strong>
      {links.map((link, i) => <a href={link} key={link} target="_blank" rel="noreferrer">
        {links.length === 1 ? 'GATE Overflow solution' : 'GATE Overflow solution ' + (i + 1)} ↗
      </a>)}
    </div>
    {question.specialNote && <p>{question.specialNote}</p>}
    {explanation && <MockQuestion key={explanation} question={{ key: question.key + '-worked', text: explanation }} />}
  </section>;
}

export default function PaperPractice({ paper, questions, onExport, onSync }) {
  const params = useSearchParams();
  const [session, setSession] = useState(empty);
  const [inputError, setInputError] = useState('');
  const storageKey = 'g4gate-yearwise-v1:' + paper.slug;
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
        if (Number.isInteger(saved?.index) && questions[saved.index] && saved.responses && saved.checked) setSession(saved);
      } catch { /* Practice also works with storage disabled. */ }
    }, 0);
    return () => clearTimeout(timer);
  }, [storageKey, questions]);

  const linkedIndex = yearwiseQuestionIndex(questions, params.get('question'));
  const index = linkedIndex < 0 ? session.index : linkedIndex;
  const question = questions[index];
  const optionType = ['MCQ', 'MSQ'].includes(question.questionType);
  const savedResponse = session.responses[question.id];
  const value = optionType ? (Array.isArray(savedResponse) ? savedResponse.filter(letter => question['opt' + letter]) : [])
    : typeof savedResponse === 'string' ? savedResponse : '';
  const checked = session.checked[question.id];
  const answered = questions.filter(q => hasResponse(session.responses[q.id])).length;
  const result = checked === 'submitted' && hasResponse(value)
    ? gradeAttempt([question], { responses: [{ key: question.key, value }] }, 0).entries[0].status : '';

  function save(next) {
    setSession(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); }
    catch { /* Practice also works with storage disabled. */ }
  }

  function move(index) {
    setInputError('');
    window.history.replaceState(null, '', yearwiseHref(paper, questions[index].number));
    save({ ...session, index });
  }

  function change(next) {
    setInputError('');
    save({ ...session, responses: { ...session.responses, [question.id]: next }, checked: { ...session.checked, [question.id]: '' } });
  }

  function check(submitted) {
    if (submitted && question.questionType === 'NAT'
      && (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim()) || !Number.isFinite(Number(value)))) {
      setInputError('Enter a number to check your answer.');
      return;
    }
    setInputError('');
    save({
      ...session,
      ...(submitted && typeof value === 'string' ? { responses: { ...session.responses, [question.id]: value.trim() } } : {}),
      checked: { ...session.checked, [question.id]: submitted ? 'submitted' : 'revealed' },
    });
  }

  return <div className={styles.layout}>
    <aside className={styles.index}>
      <nav aria-label="Question navigation">
        <div className={styles.indexHeading}><h3>Questions</h3><span>{answered} / {questions.length} attempted</span></div>
        <div className={styles.indexLinks}>
          {questions.map((q, i) => <a key={q.id} href={yearwiseHref(paper, q.number)} aria-label={'Jump to ' + questionLabel(q)}
            aria-current={i === index ? 'step' : undefined}
            className={hasResponse(session.responses[q.id]) ? styles.attempted : undefined}
            title={questionLabel(q)} onClick={event => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              move(i);
            }}>{q.number}</a>)}
        </div>
      </nav>
    </aside>
    <article className={styles.question} aria-labelledby="practice-question">
      <div className={styles.questionMeta}>
        <div>
          <p>{question.sectionName || 'Question'} · {question.number} of {questions.length}</p>
          <h3 id="practice-question">{questionLabel(question)}</h3>
        </div>
        <span>{question.marks ? question.marks + (Number(question.marks) === 1 ? ' mark' : ' marks') + ' · ' : ''}
          {question.questionType === 'SUBJECTIVE' ? 'Written response' : question.questionType}</span>
      </div>
      <MockQuestion key={question.id} question={question}>
        {optionType && <fieldset className={styles.options}>
          <legend>{question.questionType === 'MSQ' ? 'Select all that apply' : 'Select one answer'}</legend>
          {['A', 'B', 'C', 'D', 'E'].filter(letter => question['opt' + letter]).map(letter => {
            const correct = Boolean(checked) && correctYearwiseOption(question, letter);
            return <label className={correct ? styles.correct : undefined} key={letter}>
              <input type={question.questionType === 'MSQ' ? 'checkbox' : 'radio'} name={question.id}
                checked={value.includes(letter)} onChange={event => change(question.questionType === 'MCQ' ? [letter]
                  : event.target.checked ? [...value, letter].sort() : value.filter(option => option !== letter))} />
              <strong>{letter}.</strong><MockOption question={question} text={question['opt' + letter]} />
              {correct && <span className={styles.correctLabel}>Correct</span>}
            </label>;
          })}
        </fieldset>}
      </MockQuestion>
      {question.questionType === 'NAT' && <label className={styles.response}>Numerical answer
        <input inputMode="decimal" type="text" maxLength={100} value={value} onChange={event => change(event.target.value)} />
      </label>}
      {question.questionType === 'SUBJECTIVE' && <label className={styles.response}>Your response
        <textarea rows={4} maxLength={6000} value={value} onChange={event => change(event.target.value)} />
      </label>}
      {inputError && <p className={styles.wrong} role="alert">{inputError}</p>}
      <div className={styles.practiceActions}>
        <button type="button" className={styles.primary} onClick={() => check(true)} disabled={!hasResponse(value)}>
          {question.questionType === 'SUBJECTIVE' ? 'Review response' : 'Check answer'}
        </button>
        <button type="button" className={styles.secondary} onClick={() => check(false)} disabled={Boolean(checked)}>Show answer</button>
        <button type="button" className={styles.textButton} onClick={() => onExport(question.id)}>Export this question</button>
        <QuestionLink href={yearwiseHref(paper, question.number)} label={`${questionLabel(question)} in Yearwise`} />
        {onSync && <QuestionSyncButton label={questionLabel(question)} onClick={() => onSync(question.number)} />}
      </div>
      {checked && <PaperAnswer question={question} result={result} />}
      <div className={styles.navigation}>
        <button type="button" className={styles.secondary} disabled={index === 0} onClick={() => move(index - 1)}>← Previous</button>
        <button type="button" className={styles.secondary} disabled={index === questions.length - 1} onClick={() => move(index + 1)}>Next →</button>
      </div>
    </article>
  </div>;
}
