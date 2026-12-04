'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import PdfExportPanel from '@/components/PdfExportPanel';
import PdfSettingsPanel from '@/components/PdfSettingsPanel';
import QuestionSyncDialog from '@/components/QuestionSync';
import { DEFAULT_PDF_SETTINGS } from '@/lib/pdf-settings.mjs';
import { toYearwiseQuestion } from '@/lib/yearwise.mjs';
import PaperPractice from './PaperPractice';
import styles from './yearwise.module.css';

export default function YearwiseWorkspace({ paper, canSync }) {
  const router = useRouter();
  const [syncSource, setSyncSource] = useState(null);
  const [tab, setTab] = useState('practice');
  const [initialQuestionId, setInitialQuestionId] = useState('');
  const [pdfSettings, setPdfSettings] = useState({ ...DEFAULT_PDF_SETTINGS, includeAnswerKey: true, answerMode: 'toggle' });
  const [settingsValid, setSettingsValid] = useState(true);
  const questions = useMemo(() => paper.questions.map(question => toYearwiseQuestion(paper, question)), [paper]);

  function openExports(id = '') {
    setInitialQuestionId(id);
    setTab('export');
  }

  return <>
    <section className={styles.paperHeader} aria-labelledby="selected-paper">
      <div>
        <h2 id="selected-paper">{paper.title}</h2>
        <p>{paper.questionCount} questions{paper.totalMarks ? ' · ' + paper.totalMarks + ' marks' : ''}</p>
      </div>
      <div className={styles.tabs} role="group" aria-label="Paper tools">
        <button type="button" aria-pressed={tab === 'practice'} onClick={() => setTab('practice')}>Practice</button>
        <button type="button" aria-pressed={tab === 'export'} onClick={() => openExports()}>PDF &amp; LaTeX</button>
      </div>
    </section>
    {tab === 'practice' ? <PaperPractice paper={paper} questions={questions} onExport={openExports}
      onSync={canSync ? number => setSyncSource({ kind: 'yearwise', slug: paper.slug, number }) : undefined} /> :
      <section className={styles.exportArea} aria-label="Create a G4Gate PDF">
        <h2>Create your G4Gate PDF</h2>
        <PdfExportPanel key={initialQuestionId || 'full-paper'} settingsValid={settingsValid} initialQuestionId={initialQuestionId}
          payload={{ subject: 'yearwise', chapter: paper.slug, questions, pdfSettings: { ...pdfSettings, titleText: pdfSettings.titleText || paper.title } }}
          settingsControls={<PdfSettingsPanel settings={pdfSettings} onChange={setPdfSettings} onValidityChange={setSettingsValid} />}
        />
      </section>}
    {syncSource && <QuestionSyncDialog source={syncSource} onClose={() => setSyncSource(null)} onApplied={() => router.refresh()} />}
  </>;
}
