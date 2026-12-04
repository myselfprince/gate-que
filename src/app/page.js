"use client";
/* eslint-disable @next/next/no-img-element -- Question diagrams use runtime file names and explicit missing-image feedback. */
import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { v4 as uuidv4 } from 'uuid';
import { GATE_SYLLABUS } from '@/lib/syllabus';
import { safeSolutionUrl, safeGateOverflowUrl } from '@/lib/solution-links.mjs';
import { DEFAULT_PDF_SETTINGS } from '@/lib/pdf-settings.mjs';
import { CHAPTER_LOAD_BATCH, QUESTION_LOAD_OPTIONS, chapterQuestionOrder, chapterQuestionYear, loadChapterPages } from '@/lib/chapter-loading.mjs';
import { questionHeaderLabel, questionPaperNumberLabel } from '@/lib/paper-reference.mjs';
import { reconcileQuestionExamMetadata } from '@/lib/question-exam-metadata.mjs';
import PdfSettingsPanel from '@/components/PdfSettingsPanel';
import PdfExportPanel from '@/components/PdfExportPanel';
import styles from './workspace.module.css';
import YouTubeStudio from '@/components/YouTubeStudio';
import QuestionAnswerFields from '@/components/QuestionAnswerFields';
import QuestionSyncDialog, { QuestionSyncButton, useQuestionSyncAccess } from '@/components/QuestionSync';
import QuestionLink from '@/components/QuestionLink';
import QuestionLinkView from '@/components/QuestionLinkView';
import { chapterQuestionHref } from '@/lib/question-links.mjs';
import PreviewAnswerKey from '@/components/PreviewAnswerKey';
import ChapterMath from '@/components/ChapterMath';
import { answerKeyComplete } from '@/lib/question-answers.mjs';
import { isLargeRemoval, planChapterSync, storedChapterQuestion, syncBaseline } from '@/lib/chapter-sync.mjs';
import { useChapterAutosave } from '@/lib/use-chapter-autosave';
import { questionDiagramUrl } from '@/lib/year-paper-assets.mjs';
import { MockOption } from '@/components/mock/MockQuestion';

const WORKSPACE_TABS = [['editor', 'Question editor'], ['pdf', 'PDF & LaTeX'], ['youtube', 'YouTube studio']];

const shouldUseTwoCols = (q) => {
  if (!q.optA && !q.optB && !q.optC && !q.optD) return false;
  const maxLen = Math.max(
    (q.optA || "").length,
    (q.optB || "").length,
    (q.optC || "").length,
    (q.optD || "").length
  );
  const hasBlockMath = [q.optA, q.optB, q.optC, q.optD].some(opt => opt?.includes('$$'));
  const hasManyBreaks = [q.optA, q.optB, q.optC, q.optD].some(opt => (opt?.match(/\n/g) || []).length > 2);
  if (hasBlockMath || hasManyBreaks || maxLen > 65) return false;
  return true;
};

const formatCCode = (code) => {
  if (!code) return "";
  const lines = code.split('\n');
  let indentLevel = 0;
  let formatted = [];
  for (let line of lines) {
    let trimmed = line.trim();
    if (!trimmed) {
      formatted.push("");
      continue;
    }
    if (trimmed.startsWith('}')) {
      indentLevel = Math.max(0, indentLevel - 1);
    }
    formatted.push('    '.repeat(indentLevel) + trimmed);
    const openBraces = (trimmed.match(/{/g) || []).length;
    const closeBraces = (trimmed.match(/}/g) || []).length;
    if (openBraces > closeBraces) {
      indentLevel += (openBraces - closeBraces);
    } else if (closeBraces > openBraces && !trimmed.startsWith('}')) {
      indentLevel = Math.max(0, indentLevel - (closeBraces - openBraces));
    }
  }
  return formatted.join('\n');
};

const formatOptionsIndent = (opt) => {
  if (!opt) return "";
  return opt.split('\n').map((line, idx) => {
    let trimmed = line.trim();
    if (idx > 0 && trimmed !== "" && !trimmed.startsWith('$\\quad $')) {
      return '$\\quad $ ' + trimmed;
    }
    return trimmed;
  }).join('\n');
};

export default function DashboardPage() {
  return <QuestionLinkView view="dashboard"><Home /></QuestionLinkView>;
}

function Home() {
  const canSync = useQuestionSyncAccess();
  const [syncSource, setSyncSource] = useState(null);
  const [activeTab, setActiveTab] = useState('editor');
  const youtubeStudioRef = useRef(null);
  const [questions, setQuestions] = useState([]);
  const [history, setHistory] = useState([]);
  const [bulkText, setBulkText] = useState("");
  const [lockCount, setLockCount] = useState(0);
  const lockInputRef = useRef(null);
  const availableSubjects = Object.keys(GATE_SYLLABUS);
  const [subject, setSubject] = useState(availableSubjects[0]);
  const [chapter, setChapter] = useState(GATE_SYLLABUS[availableSubjects[0]][0]);
  const [syncedCount, setSyncedCount] = useState(0);
  const [isDirty, setIsDirty] = useState(false);
  const [imgCacheBuster, setImgCacheBuster] = useState(() => Date.now());
  const [imageErrors, setImageErrors] = useState(() => new Set());
  const [missingFocusIndex, setMissingFocusIndex] = useState(0);
  const [blankFocusIndex, setBlankFocusIndex] = useState(0)
  const [activePasteIndex, setActivePasteIndex] = useState(null);
  const [inlinePasteText, setInlinePasteText] = useState("");
  const [imageTextWidth, setImageTextWidth] = useState(70);
  const [pdfSettings, setPdfSettings] = useState({ ...DEFAULT_PDF_SETTINGS });
  const [pdfSettingsValid, setPdfSettingsValid] = useState(true);
  const [toast, setToast] = useState(null);
  const [isReviving, setIsReviving] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [questionLimit, setQuestionLimit] = useState(String(CHAPTER_LOAD_BATCH));
  const [databaseState, setDatabaseState] = useState(null);
  const [draftReady, setDraftReady] = useState(false);
  const databaseRequestRef = useRef(0);
  const databaseAbortRef = useRef(null);
  const selectionChangedRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState([]);
  const [currentSearchIndex, setCurrentSearchIndex] = useState(0);
  const [hasJumped, setHasJumped] = useState(false);
  const [showMissingDropdown, setShowMissingDropdown] = useState(false);
  const [showBlankDropdown, setShowBlankDropdown] = useState(false);
  const [blankBulkText, setBlankBulkText] = useState("");
  // VIEW FILTERS
  const [filterYear, setFilterYear] = useState('All');
  const [questionOrder, setQuestionOrder] = useState('chapter');
  const orderedQuestions = useMemo(() => chapterQuestionOrder(questions, questionOrder), [questions, questionOrder]);
  const [hideBulkLocked, setHideBulkLocked] = useState(false);
  const [hidePosLocked, setHidePosLocked] = useState(false);
  // REVIEW VIEW: compact preview-only cards for fast answer checking
  const [previewOnly, setPreviewOnly] = useState(false);
  const [previewColumns, setPreviewColumns] = useState(1);
  const [editingIds, setEditingIds] = useState(() => new Set());
  const [answerFilter, setAnswerFilter] = useState('all');
  const [answerFilterIds, setAnswerFilterIds] = useState(() => new Set());
  const lastMissingJumpRef = useRef(0);
  // PINNED TOOLBAR: a slim copy appears under the tabs once the full toolbar scrolls away.
  const [toolsCompact, setToolsCompact] = useState(false);
  const toolsRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem('gate-review-view') || 'null');
        if (saved?.previewOnly === true) setPreviewOnly(true);
        if (saved?.previewColumns === 2) setPreviewColumns(2);
      } catch { /* The layout preference is optional. */ }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const tools = toolsRef.current;
    if (!tools || activeTab !== 'editor') return;
    const observer = new IntersectionObserver(([entry]) => {
      setToolsCompact(!entry.isIntersecting && entry.boundingClientRect.bottom < 64);
    }, { rootMargin: '-64px 0px 0px 0px' });
    observer.observe(tools);
    return () => observer.disconnect();
  }, [activeTab]);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  const saveHistory = () => {
    setHistory(prev => [...prev, JSON.parse(JSON.stringify(questions))].slice(-20));
  };

  const handleUndo = () => {
    if (history.length === 0) return showToast("Nothing to undo!", "info");
    const prevHistory = [...history];
    const previousState = prevHistory.pop();
    setHistory(prevHistory);
    setQuestions(previousState);
    setIsDirty(true);
    showToast("⏪ Undid recent change!");
  };

  const loadChapterState = (sub, chap) => {
    const draftKey = `gate_draft_${sub}_${chap}`;
    const draft = localStorage.getItem(draftKey);
    if (draft) {
      const parsed = JSON.parse(draft);
      setQuestions(parsed.questions || []);
      setSyncedCount(parsed.syncedCount || 0);
      setLockCount(parsed.lockCount || 0);
      setIsDirty(parsed.isDirty || false);
      setDatabaseState(parsed.databaseState || null);
    } else {
      setQuestions([]);
      setSyncedCount(0);
      setLockCount(0);
      setIsDirty(false);
      setDatabaseState(null);
    }
    setHistory([]);
    setSearchQuery("");
    setHasJumped(false);
    setFilterYear('All');
    setHideBulkLocked(false);
    setHidePosLocked(false);
    setShowMissingDropdown(false);
    setShowBlankDropdown(false);
    setImageErrors(new Set());
    setDraftReady(true);
  };

  const loadFromMongoDB = async (sub, chap, { append = false } = {}) => {
    if (!append && isDirty) {
      // Save pending edits first; ask only if they cannot be saved (for example after a conflict).
      const flushed = databaseState?.baseline ? await autosave.flush() : { ok: false };
      if (!flushed.ok && !confirm('Load from the database and replace your unsaved changes in this chapter?')) return;
    }
    selectionChangedRef.current = true;
    const requestId = ++databaseRequestRef.current;
    databaseAbortRef.current?.abort();
    const controller = new AbortController();
    databaseAbortRef.current = controller;
    setDraftReady(true);
    setIsReviving(true);
    try {
      const loadedChapter = await loadChapterPages(async (offset, limit) => {
        const params = new URLSearchParams({ subject: sub, chapter: chap, limit, offset, paperReferences: '1' });
        const res = await fetch(`/api/chapters?${params}`, { cache: 'no-store', signal: controller.signal });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Could not load questions from the database.');
        return data.data;
      }, {
        count: questionLimit === 'all' ? Infinity : Number(questionLimit),
        ...(append && { offset: databaseState.loadedCount, expectedRevision: databaseState.updatedAt }),
      });
      if (requestId !== databaseRequestRef.current) return;
      if (loadedChapter) {
        const loaded = loadedChapter.questions;
        const loadedCount = (append ? databaseState.loadedCount : 0) + loaded.length;
        const totalQuestions = loadedChapter.totalQuestions ?? loadedCount;
        setQuestions(prev => append ? [...prev, ...loaded] : loaded);
        setSyncedCount(prev => append ? prev + loaded.length : loaded.length);
        let nextLock = lockCount;
        if (!append) {
          nextLock = Math.min(loadedChapter.lockCount || 0, loaded.length);
          setIsDirty(false);
          setImageErrors(new Set());
        } else if (loadedChapter.lockCount > databaseState.loadedCount) {
          nextLock = questions.length + Math.min(loaded.length, loadedChapter.lockCount - databaseState.loadedCount);
        }
        setLockCount(nextLock);
        // Autosave compares against this snapshot of what the database holds. Appending to a
        // screen that was never linked (an old draft) cannot be compared, so it stays unlinked.
        const baseline = !append ? syncBaseline(loaded) : databaseState.baseline && [...databaseState.baseline, ...syncBaseline(loaded)];
        setDatabaseState({ loadedCount, totalQuestions, updatedAt: loadedChapter.updatedAt, ...(baseline && { baseline, savedLockCount: append ? (databaseState.savedLockCount ?? 0) + (nextLock - lockCount) : nextLock }) });
        autosave.resetStatus();
        setHistory([]);
        showToast(`✅ Loaded ${loadedCount} of ${totalQuestions} questions.`, 'success');
      } else {
        showToast("ℹ️ No DB data found. Loaded local draft; it will be saved as a new chapter.", "info");
        loadChapterState(sub, chap);
        // Nothing is stored for this chapter yet, so autosave may create it from what is on screen.
        let draftQuestions = [];
        try { draftQuestions = JSON.parse(localStorage.getItem(`gate_draft_${sub}_${chap}`) || 'null')?.questions || []; } catch { /* No usable draft. */ }
        setDatabaseState({ loadedCount: 0, totalQuestions: 0, updatedAt: null, baseline: [], savedLockCount: 0 });
        if (draftQuestions.length) setIsDirty(true);
        autosave.resetStatus();
      }
    } catch (error) {
      if (!controller.signal.aborted && requestId === databaseRequestRef.current) showToast(`❌ ${error.message}`, 'error');
    } finally {
      if (requestId === databaseRequestRef.current) {
        databaseAbortRef.current = null;
        setIsReviving(false);
        if (!append) {
          setSearchQuery("");
          setHasJumped(false);
          setFilterYear('All');
          setHideBulkLocked(false);
          setHidePosLocked(false);
        }
      }
    }
  };
  useEffect(() => () => databaseAbortRef.current?.abort(), []);

  useEffect(() => {
    let active = true;
    const restoreSelection = (savedSub, savedChap) => {
      if (!active || selectionChangedRef.current) return;
      const sub = GATE_SYLLABUS[savedSub] ? savedSub : availableSubjects[0];
      const chap = GATE_SYLLABUS[sub].includes(savedChap) ? savedChap : GATE_SYLLABUS[sub][0];
      setSubject(sub);
      setChapter(chap);
      loadChapterState(sub, chap);
    };
    fetch('/api/preferences')
      .then(res => res.json())
      .then(data => {
        restoreSelection(data.data?.lastSubject, data.data?.lastChapter);
      })
      .catch(err => {
        console.error("Failed to load preferences", err);
        restoreSelection();
      });
    return () => { active = false; };
  // Restore the selection and local draft once. Database questions load only on button clicks.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!searchQuery.trim()) {
        setSearchResults([]);
        setCurrentSearchIndex(0);
        setHasJumped(false);
        return;
      }
      const lowerQuery = searchQuery.toLowerCase();
      const matches = [];
      orderedQuestions.forEach(({ question: q, index: idx }) => {
        if (q.isBlank) return;
        const isLocked = idx < lockCount;
        if (!isLocked) {
          const matchesSearch =
            (q.text && q.text.toLowerCase().includes(lowerQuery)) ||
            (q.code && q.code.toLowerCase().includes(lowerQuery)) ||
            (q.optA && q.optA.toLowerCase().includes(lowerQuery)) ||
            (q.optB && q.optB.toLowerCase().includes(lowerQuery)) ||
            (q.optC && q.optC.toLowerCase().includes(lowerQuery)) ||
            (q.optD && q.optD.toLowerCase().includes(lowerQuery)) ||
            questionPaperNumberLabel(q).toLowerCase().includes(lowerQuery);
          if (matchesSearch) matches.push(idx);
        }
      });
      setSearchResults(matches);
      setCurrentSearchIndex(0);
      setHasJumped(false);
    }, 100);
    return () => clearTimeout(timer);
  }, [searchQuery, orderedQuestions, lockCount]);

  const syncPreferences = async (newSubject, newChapter) => {
    try {
      await fetch('/api/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject: newSubject, chapter: newChapter })
      });
    } catch (e) {
      console.error("Background sync failed", e);
    }
  };

  // Before another topic loads, send this chapter's pending edits. If that fails they stay
  // in this browser's draft and are saved when you come back to the chapter.
  const leaveChapter = async () => {
    if (!isDirty || !databaseState?.baseline) return;
    const result = await autosave.flush();
    if (!result.ok) showToast('Some changes in this chapter are not saved to the database yet. They are kept in this browser and will be saved when you come back.', 'info');
  };

  const handleSubjectChange = async (e) => {
    const selectedSubject = e.target.value;
    await leaveChapter();
    selectionChangedRef.current = true;
    databaseRequestRef.current++;
    const defaultChapter = GATE_SYLLABUS[selectedSubject][0];
    setSubject(selectedSubject);
    setChapter(defaultChapter);
    syncPreferences(selectedSubject, defaultChapter);
    loadChapterState(selectedSubject, defaultChapter);
    autosave.resetStatus();
  };

  const handleChapterChange = async (e) => {
    const selectedChapter = e.target.value;
    await leaveChapter();
    selectionChangedRef.current = true;
    databaseRequestRef.current++;
    setChapter(selectedChapter);
    syncPreferences(subject, selectedChapter);
    loadChapterState(subject, selectedChapter);
    autosave.resetStatus();
  };

  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = 'You have unsaved changes. Are you sure you want to exit?';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (!draftReady || isReviving) return;
    const draftKey = `gate_draft_${subject}_${chapter}`;
    if (isDirty) {
      localStorage.setItem(draftKey, JSON.stringify({ questions, syncedCount, isDirty, lockCount, databaseState }));
    } else {
      localStorage.removeItem(draftKey);
    }
  }, [questions, syncedCount, isDirty, subject, chapter, lockCount, databaseState, draftReady, isReviving]);

  useEffect(() => {
    if (lockInputRef.current) {
      lockInputRef.current.value = lockCount > 0 ? lockCount : '';
    }
  }, [lockCount]);

  const forceRefreshPreview = () => {
    setImgCacheBuster(Date.now());
    setImageErrors(new Set());
    showToast("🔄 Previews refreshed", "info");
  };

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const scrollToBottom = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });

  const saveToMongoDB = async (overrideLockCount = null, isSilent = false) => {
    if (isReviving || isSaving) return false;
    const lockVal = overrideLockCount !== null ? overrideLockCount : lockCount;
    const isPartial = databaseState && databaseState.loadedCount < databaseState.totalQuestions;
    if (!isSilent) {
      const details = isPartial
        ? `Save the ${questions.length} questions on screen to "${subject} - ${chapter}"? The ${databaseState.totalQuestions - databaseState.loadedCount} questions not yet loaded will be preserved.`
        : `This will overwrite "${subject} - ${chapter}" with the ${questions.length} questions currently on your screen. Continue?`;
      if (!confirm(details)) {
        return false;
      }
    }
    setIsSaving(true);
    try {
      if (!isSilent) showToast("Saving to DB...", "info");

      const cleanQuestions = questions.map(storedChapterQuestion);

      const res = await fetch('/api/chapters', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subject, chapter, questions: cleanQuestions, lockCount: lockVal,
          ...(databaseState ? { loadedCount: databaseState.loadedCount, expectedUpdatedAt: databaseState.updatedAt } : {}) })
      });
      const data = await res.json();
      if (data.success) {
        setSyncedCount(questions.length);
        setIsDirty(false);
        const savedLock = Math.min(data.data.lockCount ?? lockVal, questions.length);
        setDatabaseState({ loadedCount: questions.length, totalQuestions: data.data.totalQuestions ?? questions.length, updatedAt: data.data.updatedAt, baseline: syncBaseline(cleanQuestions), savedLockCount: savedLock });
        setLockCount(savedLock);
        
        // Refresh the dropdown UI by removing the _justFilled tags locally
        setQuestions(prev => prev.map(q => ({ ...q, _justFilled: false })));
        
        if (!isSilent) showToast(`✅ Saved successfully!`);
        return data.data;
      } else {
        showToast("❌ Error saving to DB: " + data.error, "error");
        return false;
      }
    } catch (error) {
      showToast("❌ Error connecting to database", "error");
      return false;
    } finally {
      setIsSaving(false);
    }
  };
  const autosave = useChapterAutosave({
    subject, chapter, questions, lockCount, databaseState, setDatabaseState, isDirty, setIsDirty,
    enabled: draftReady && !isReviving && !isSaving,
    onFullSave: () => saveToMongoDB(null, true),
    onLockCorrected: (shown, stored) => {
      setLockCount(shown);
      if (stored > shown) showToast('Questions beyond this batch are bulk-locked. Load all questions to change the chapter-wide lock.', 'info');
    },
  });

  // "Save to database": with autosave on, this only sends pending changes now. The first save of
  // a chapter that was never loaded from the database still asks before overwriting it.
  const saveNow = async ({ lockCount: lockOverride, quiet = false } = {}) => {
    if (!databaseState?.baseline) return saveToMongoDB(lockOverride ?? null, quiet);
    const plan = planChapterSync({ baseline: databaseState.baseline, lockCount: databaseState.savedLockCount ?? 0 }, questions, lockOverride ?? lockCount);
    let allowLargeRemoval = false;
    if (!plan.needsFullSave && isLargeRemoval(plan, databaseState.baseline.length)) {
      if (!confirm(`Save this change? It removes ${plan.removed} question${plan.removed === 1 ? '' : 's'} from "${subject} - ${chapter}" in the database.`)) return false;
      allowLargeRemoval = true;
    }
    const result = await autosave.flush({ allowLargeRemoval, ...(lockOverride !== undefined && { lockCount: lockOverride }) });
    if (result.ok && !quiet) showToast('✅ All changes saved.');
    if (!result.ok && result.message) showToast(`❌ ${result.message}`, 'error');
    return result.ok ? (result.data || true) : false;
  };

  const handleLock = async (e) => {
    e.preventDefault();
    const val = parseInt(lockInputRef.current?.value || 0, 10);
    if (isNaN(val) || val < 0 || val > questions.length) {
      return showToast(`❌ Invalid lock number. Must be between 0 and ${questions.length}`, "error");
    }
    setLockCount(val);
    showToast("Saving lock state to DB...", "info");
    const saved = await saveNow({ lockCount: val, quiet: true });
    if (saved) {
      if (saved.lockCount > val) {
        showToast('Questions beyond this batch are bulk-locked. Load all questions to change the chapter-wide lock.', 'info');
        return;
      }
      if (val === 0) showToast("🔓 All questions bulk-unlocked & Saved!");
      else showToast(`🔒 Bulk Locked Qs 1 to ${val} & Saved!`);
    }
  };

  const handleJump = (e) => {
    e.preventDefault();
    // Read from the submitted form: the full toolbar and the pinned compact bar each have one.
    const jumpInput = e.currentTarget.elements.namedItem('jump');
    const jumpValue = jumpInput?.value;
    if (!jumpValue) return;
    const targetQNum = parseInt(jumpValue, 10);
    const target = document.getElementById(`question-${targetQNum}`);
    
    if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
    } else {
        const jumpIndex = targetQNum - 1;
        const targetQ = questions[jumpIndex];
        if (targetQ) {
            let reasons = [];
            if (filterYear !== 'All' && (targetQ.isBlank || chapterQuestionYear(targetQ) !== filterYear)) reasons.push("Year Filter");
            if (hideBulkLocked && jumpIndex < lockCount) reasons.push("Hide Bulk Locked");
            if (hidePosLocked && targetQ.isPosLocked) reasons.push("Hide Pos Locked");
            if (answerFilter !== 'all') reasons.push("Answer filter");
            
            if (reasons.length > 0) {
                showToast(`❌ Question ${jumpValue} exists but is hidden by: ${reasons.join(' & ')}`, "error");
            } else {
                showToast(`❌ Question ${jumpValue} not found in view.`, "error");
            }
        } else {
            showToast(`❌ Question ${jumpValue} does not exist.`, "error");
        }
    }
    if (jumpInput) jumpInput.value = "";
  };

  const jumpToMatch = (index) => {
    if (searchResults.length === 0) return;
    const targetQIdx = searchResults[index];
    const targetEl = document.getElementById(`question-${targetQIdx + 1}`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const card = targetEl.querySelector('.question-card') || targetEl;
      if (card) {
        card.style.transition = 'box-shadow 0.3s ease-in-out';
        card.style.boxShadow = '0 0 20px 5px #89b4fa';
        setTimeout(() => { card.style.boxShadow = 'none'; }, 1500);
      }
    } else {
      showToast(`Match is in Q${targetQIdx + 1}, but it's hidden by your active filters!`, "error");
    }
  };

  const handleNextMatch = (e) => {
    if (e) e.preventDefault();
    if (searchResults.length === 0) return showToast("No match found", "info");
    let targetIndex = currentSearchIndex;
    if (hasJumped) {
      targetIndex = (currentSearchIndex + 1) % searchResults.length;
      setCurrentSearchIndex(targetIndex);
    } else {
      setHasJumped(true);
    }
    jumpToMatch(targetIndex);
  };

  const handlePrevMatch = (e) => {
    if (e) e.preventDefault();
    if (searchResults.length === 0) return showToast("No match found", "info");
    let targetIndex = currentSearchIndex;
    if (hasJumped) {
      targetIndex = (currentSearchIndex - 1 + searchResults.length) % searchResults.length;
      setCurrentSearchIndex(targetIndex);
    } else {
      setHasJumped(true);
    }
    jumpToMatch(targetIndex);
  };

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!searchQuery.trim()) return;
      if (e.shiftKey) {
        handlePrevMatch();
      } else {
        handleNextMatch();
      }
    }
  };

  const syncImages = (questionsArray, currentLockCount) => {
    return questionsArray.map((q, idx) => {
      if (idx < currentLockCount || q.isPosLocked || q.isBlank || q.syncedAssetSource) return q;
      const expectedNum = idx + 1;
      const syncStr = (str) => str ? str.split(',').map(s => s.replace(/\d+/, expectedNum)).join(',') : "";
      
      // --- NEW: Smart Option Translator ---
      const syncOpt = (opt, letter) => {
        if (!opt) return opt;
        // If the AI gave us the generic "IMG:optA", auto-translate it to the real number!
        if (opt.match(/IMG:opt[a-d]/i)) {
            return opt.replace(/IMG:opt[a-d]/i, `IMG:${expectedNum}${letter}`);
        }
        // Otherwise, if it has an old number, sync it to the new expected number
        if (opt.startsWith('IMG:')) {
            return opt.replace(/\d+/, expectedNum);
        }
        return opt;
      };

      return {
        ...q,
        diagram: q.diagram === "auto" ? expectedNum.toString() : syncStr(q.diagram),
        optA: syncOpt(q.optA, 'a'),
        optB: syncOpt(q.optB, 'b'),
        optC: syncOpt(q.optC, 'c'),
        optD: syncOpt(q.optD, 'd')
      };
    });
  };

  const insertFlow = (questionsArr, startIndex, newItems, currentLockCount) => {
    let result = [...questionsArr];
    let itemsToPlace = [...newItems];
    let i = startIndex;
    while (itemsToPlace.length > 0) {
      if (i >= result.length) {
        result.push(itemsToPlace.shift());
      } else {
        // ✅ CHANGED: Treat blank questions as weak targets, ignoring their lock state
        const isSpotLocked = (i < currentLockCount) || (result[i].isPosLocked && !result[i].isBlank);
        if (isSpotLocked) {
          i++;
          continue;
        }
        if (result[i].isBlank) {
          result[i] = itemsToPlace.shift();
        } else {
          itemsToPlace.push(result[i]);
          result[i] = itemsToPlace.shift();
        }
      }
      i++;
    }
    let lastLockedIdx = -1;
    for (let j = 0; j < result.length; j++) {
      if (j < currentLockCount || result[j].isPosLocked) {
        lastLockedIdx = j;
      }
    }
    if (lastLockedIdx < result.length - 1) {
      const tail = result.slice(lastLockedIdx + 1);
      tail.sort((a, b) => {
        if (a.isBlank && !b.isBlank) return 1;
        if (!a.isBlank && b.isBlank) return -1;
        const ya = parseInt(a.year) || 2026;
        const yb = parseInt(b.year) || 2026;
        return ya - yb;
      });
      result = [...result.slice(0, lastLockedIdx + 1), ...tail];
    }
    return syncImages(result, currentLockCount);
  };

  const handleMoveQuestion = (currentIndex, e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const targetQNum = parseInt(e.target.value, 10);
      if (isNaN(targetQNum) || targetQNum < 1) {
        return showToast("❌ Invalid target question number", "error");
      }
      const targetIndex = targetQNum - 1;
      if (currentIndex < lockCount) return showToast("❌ Cannot move a bulk-locked question!", "error");
      if (targetIndex < lockCount) return showToast(`❌ Cannot move into bulk-locked zone (Qs 1-${lockCount})!`, "error");
      
      // ✅ CHANGED: Allow moving to a locked position IF it is a blank question
      if (questions[targetIndex]?.isPosLocked && !questions[targetIndex]?.isBlank) {
          return showToast(`❌ Position Q${targetQNum} is already Locked! Unlock it first.`, "error");
      }

      saveHistory();
      const movingQ = { ...questions[currentIndex], isPosLocked: true };
      let updated = [...questions];
      updated[currentIndex] = { id: generateId(), isBlank: true, isPosLocked: false, text: "", diagram: "", ext: ".png", optA: "", optB: "", optC: "", optD: "", natAnswer: "", year: "2026", marks: "1" };
      updated = insertFlow(updated, targetIndex, [movingQ], lockCount);
      setQuestions(updated);
      setIsDirty(true);
      e.target.value = '';
      setTimeout(() => {
        const targetEl = document.getElementById(`question-${targetQNum}`);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const targetCard = targetEl.querySelector('.question-card') || targetEl;
          targetCard.style.transition = 'box-shadow 0.3s ease-in-out';
          targetCard.style.boxShadow = '0 0 15px 5px #a6e3a1';
          setTimeout(() => { targetCard.style.boxShadow = 'none'; }, 1500);
        } else {
            showToast(`✅ Moved to Q${targetQNum}, but it's hidden by your active filters!`, "info");
        }
      }, 150);
      showToast(`✅ Moved and permanently locked to Q${targetQNum}!`);
    }
  };

  const togglePosLock = (id) => {
    saveHistory();
    setQuestions(questions.map(q => q.id === id ? { ...q, isPosLocked: !q.isPosLocked } : q));
    setIsDirty(true);
  };

  const clearToBlank = (id) => {
    saveHistory();
    setQuestions(questions.map(q => {
      if (q.id === id) {
        return { ...q, isBlank: true, optLayout: "auto", isPosLocked: true, text: "", code: "", diagram: "", ext: ".png", optA: "", optB: "", optC: "", optD: "", optE: "", natAnswer: "", correctOptions: [], natRange: null, questionType: undefined, paperQuestionNumber: '', source: undefined, syncKey: undefined, syncedAssetSource: undefined, acceptedOptionSets: undefined, acceptedNatRanges: undefined, answer: '', referenceAnswer: '', tempPaste: "", solutionUrl: "", gateOverflowUrl: "" };
      }
      return q;
    }));
    setIsDirty(true);
    showToast("🗑️ Cleared to Blank & Locked position!", "info");
  };

  const removeQuestionCompletely = (id) => {
    const idx = questions.findIndex(q => q.id === id);
    const hasLocksBelow = questions.slice(idx + 1).some(q => q.isPosLocked);
    if (hasLocksBelow) {
      if (!confirm("⚠️ There are Pos-Locked questions below this one. Deleting this completely will shift them UP and change their numbers. Use 'Clear to Blank' if you want to preserve numbering. Proceed anyway?")) {
        return;
      }
    }
    saveHistory();
    let filtered = questions.filter(q => q.id !== id);
    filtered = syncImages(filtered, lockCount);
    setQuestions(filtered);
    setIsDirty(true);
    showToast("🗑️ Deleted completely & shifted sequence up!", "info");
  };

  const addBlankAt = (index) => {
    saveHistory();
    const blank = { id: generateId(), optLayout: "auto", isBlank: true, isPosLocked: true, text: "", diagram: "", ext: ".png", optA: "", optB: "", optC: "", optD: "", natAnswer: "", year: "2026", marks: "1" };
    let updated = insertFlow([...questions], index, [blank], lockCount);
    setQuestions(updated);
    setIsDirty(true);
    showToast(`➕ Added Blank Placeholder!`);
  };

  const missingIndices = questions.map((q, idx) => {
    if (q.isBlank) return null;
    const textNeedsImg = q.text && (q.text.includes('[DIAGRAM_PLACEHOLDER]') || q.text.includes('[IMG_'));
    const noDiagramSet = !q.diagram || q.diagram.trim() === '';
    const incompleteOptImg = q.optA === 'IMG:' || q.optB === 'IMG:' || q.optC === 'IMG:' || q.optD === 'IMG:';
    let has404 = false;
    const imageList = q.diagram ? q.diagram.split(',').map(s => s.trim()).filter(Boolean) : [];
    imageList.forEach((imgName) => {
      if (imageErrors.has(buildImagePath(imgName, q))) has404 = true;
    });
    ['optA', 'optB', 'optC', 'optD'].forEach(opt => {
      if (q[opt]?.startsWith('IMG:')) {
        const imgName = q[opt].replace('IMG:', '').trim();
        if (imgName && imageErrors.has(buildImagePath(imgName, q))) has404 = true;
      }
    });
    if ((textNeedsImg && noDiagramSet) || incompleteOptImg || has404) return idx + 1;
    return null;
  }).filter(val => val !== null);

  const handleNextMissingImage = () => {
    if (missingIndices.length === 0) return;
    const targetQNum = missingIndices[missingFocusIndex % missingIndices.length];
    const targetEl = document.getElementById(`question-${targetQNum}`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth' });
      const card = targetEl.querySelector('.question-card') || targetEl;
      card.style.transition = 'box-shadow 0.3s ease-in-out';
      card.style.boxShadow = '0 0 15px 5px #f38ba8';
      setTimeout(() => { card.style.boxShadow = 'none'; }, 1500);
    } else {
      showToast(`Missing image in Q${targetQNum} is hidden by your active filters.`, "error");
    }
    setMissingFocusIndex(prev => prev + 1);
  };
  const blankIndices = questions.map((q, idx) => (q.isBlank || q._justFilled) ? idx + 1 : null).filter(val => val !== null);

  const handleNextBlank = () => {
    if (blankIndices.length === 0) return;
    const targetQNum = blankIndices[blankFocusIndex % blankIndices.length];
    const targetEl = document.getElementById(`question-${targetQNum}`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Apply shadow directly to the element since blanks don't have the .question-card class
      targetEl.style.transition = 'box-shadow 0.3s ease-in-out';
      targetEl.style.boxShadow = '0 0 15px 5px #f9e2af'; // Yellow glow for blanks
      setTimeout(() => { targetEl.style.boxShadow = 'none'; }, 1500);
    } else {
      showToast(`Blank Q${targetQNum} is hidden by your active filters.`, "error");
    }
    setBlankFocusIndex(prev => prev + 1);
  };
  const handleBulkBlankFill = () => {
    if (!blankBulkText.trim()) return showToast("Nothing to paste!", "info");
    saveHistory();

    const parsedQs = processExtractedQuestions(blankBulkText, 0);
    if (parsedQs.length === 0) return showToast("No valid questions found in text", "error");

    let updatedQuestions = [...questions];
    
    // Find only the TRULY empty blanks (ignoring ones we just filled)
    const actualBlankIndices = updatedQuestions
      .map((q, idx) => q.isBlank && !q._justFilled ? idx : -1)
      .filter(idx => idx !== -1);

    if (actualBlankIndices.length === 0) {
      return showToast("No empty blanks available to fill!", "error");
    }

    let fillCount = 0;
    for (let i = 0; i < parsedQs.length; i++) {
      if (i < actualBlankIndices.length) {
         const targetIdx = actualBlankIndices[i];
         
         // Overwrite the blank with the parsed question, but keep its ID and Lock State
         updatedQuestions[targetIdx] = {
           ...parsedQs[i],
           id: updatedQuestions[targetIdx].id,
           isPosLocked: updatedQuestions[targetIdx].isPosLocked,
           isBlank: false,
           _justFilled: true, // Temporary flag to keep it in the dropdown as Green
         };
         fillCount++;
      }
    }

    setQuestions(updatedQuestions);
    setIsDirty(true);
    setBlankBulkText("");
    
    if (parsedQs.length > fillCount) {
      showToast(`✅ Filled ${fillCount} blanks. Ignored ${parsedQs.length - fillCount} extra questions.`, "info");
    } else {
      showToast(`✅ Chronologically filled ${fillCount} blank(s)!`);
    }
  };

  const generateId = () => uuidv4();
  const getYearOptions = () => { let opts = []; for (let y = Math.max(2026, new Date().getFullYear()); y >= 1983; y--) opts.push(y); return opts; };

  const availableYears = ['All', ...Array.from(new Set(questions.filter(q => !q.isBlank).map(chapterQuestionYear).filter(Boolean))).sort((a, b) => Number(b) - Number(a))];

  const processExtractedQuestions = (textStr, startIndexOffset = 0) => {
    if (!textStr || !textStr.trim()) return [];
    let cleanedTextStr = textStr.replace(/\$\$/g, '$').replace(/\n(?:\s*\n)+/g, '\n');
    let parts = cleanedTextStr.split(/QUESTION:\s*/i);
    let newQuestions = [];
    
    parts.forEach(part => {
      if (!part.trim()) return;
      let qText = part; let codeText = ""; let optionsText = "";
      
      let optMatch = qText.match(/OPTIONS:\s*(.*)/is);
      if (optMatch) { optionsText = optMatch[1].trim(); qText = qText.replace(/OPTIONS:\s*(.*)/is, '').trim(); }
      
      let codeMatch = qText.match(/CODE:\s*(.*)/is);
      if (codeMatch) { codeText = codeMatch[1].trim(); qText = qText.replace(/CODE:\s*(.*)/is, '').trim(); }
      
      qText = qText.replace(/^([Q]?[\d\.]+)\s*/i, '');
      
      let hasDiagram = qText.includes('[DIAGRAM_PLACEHOLDER]') || qText.includes('[IMG_1]');
      let rawOptionsArray = optionsText.split(';');
      let needsManualOptionFix = false;
      let finalOptA = "", finalOptB = "", finalOptC = "", finalOptD = "";
      
      if (rawOptionsArray.length > 4) {
        needsManualOptionFix = true;
        finalOptA = optionsText;
      } else {
        finalOptA = formatOptionsIndent(rawOptionsArray[0] ? rawOptionsArray[0].trim() : "");
        finalOptB = formatOptionsIndent(rawOptionsArray[1] ? rawOptionsArray[1].trim() : "");
        finalOptC = formatOptionsIndent(rawOptionsArray[2] ? rawOptionsArray[2].trim() : "");
        finalOptD = formatOptionsIndent(rawOptionsArray[3] ? rawOptionsArray[3].trim() : "");
      }
      
      const { question: extractedQuestion } = reconcileQuestionExamMetadata({
        id: generateId(),
        isBlank: false, isPosLocked: false, needsManualOptionFix, isCodeOptions: false,
        text: qText.trim(),
        code: formatCCode(codeText),
        year: "2026", marks: "1",
        diagram: hasDiagram ? "auto" : "", ext: ".png",
        optA: finalOptA, optB: finalOptB, optC: finalOptC, optD: finalOptD,
        natAnswer: "",
        optLayout: "auto"
      });
      newQuestions.push(extractedQuestion);
    });

    return newQuestions.map((q, idx) => {
      // 1. We calculate your math formula ONCE here
      const expectedNum = questions.length + idx + startIndexOffset + 1;
      
      // 2. We use it to magically translate AI generic names to specific files (optA -> 130a)
      const autoReplaceOpt = (opt, letter) => {
          if (opt && opt.match(/IMG:opt[a-d]/i)) {
              return opt.replace(/IMG:opt[a-d]/i, `IMG:${expectedNum}${letter}`);
          }
          return opt;
      };

      return {
        ...q, 
        // 3. We ALSO use the math variable here for the main question diagram
        diagram: q.diagram === "auto" ? expectedNum.toString() : q.diagram,
        optA: autoReplaceOpt(q.optA, 'a'),
        optB: autoReplaceOpt(q.optB, 'b'),
        optC: autoReplaceOpt(q.optC, 'c'),
        optD: autoReplaceOpt(q.optD, 'd')
      };
    });
  };

  const parseAllPastedText = () => {
    saveHistory();
    const newQs = processExtractedQuestions(bulkText, questions.length);
    setQuestions([...questions, ...newQs]);
    setIsDirty(true);
    setBulkText("");
    setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }), 100);
    showToast(`Parsed ${newQs.length} questions from text!`);
  };

  const handleInlinePaste = (index) => {
    saveHistory();
    const newQs = processExtractedQuestions(inlinePasteText, index);
    if (newQs.length === 0) return;
    let updated = insertFlow([...questions], index, newQs, lockCount);
    setQuestions(updated);
    setIsDirty(true);
    setInlinePasteText("");
    setActivePasteIndex(null);
    showToast(`Inserted ${newQs.length} questions inline!`);
  };

  const handleBlankPaste = (index, textToParse) => {
    saveHistory();
    const newQs = processExtractedQuestions(textToParse, index);
    if (newQs.length === 0) return showToast("❌ No valid questions found in text", "error");
    let updated = [...questions];
    const firstNew = newQs.shift();
    updated[index] = { ...firstNew, isPosLocked: updated[index].isPosLocked, id: updated[index].id, isBlank: false };
    if (newQs.length > 0) {
      updated = insertFlow(updated, index + 1, newQs, lockCount);
    }
    setQuestions(updated);
    setIsDirty(true);
    showToast(`✅ Filled blank ${newQs.length > 0 ? `and flowed ${newQs.length} more` : ''}!`);
  };

  const updateQ = (id, field, value) => {
let finalValue = value;
if (typeof value === 'string' && ['text', 'optA', 'optB', 'optC', 'optD', 'natAnswer'].includes(field)) {
finalValue = value.replace(/\$\$/g, '$').replace(/\n(?:\s*\n)+/g, '\n');
}
setQuestions(questions.map((q, idx) => {
if (q.id === id) {
// AUTO-MAGIC IMAGE FIX: Catch manual typing of IMG:optA
if (typeof finalValue === 'string' && finalValue.match(/IMG:opt[a-d]/i)) {
const expectedNum = idx + 1;
let letter = '';
if (field === 'optA') letter = 'a';
else if (field === 'optB') letter = 'b';
else if (field === 'optC') letter = 'c';
else if (field === 'optD') letter = 'd';

if (letter) {
finalValue = finalValue.replace(/IMG:opt[a-d]/i, `IMG:${expectedNum}${letter}`);
}
}
const updated = { ...q, [field]: finalValue };
if (['year', 'examPaper', 'setNum', 'paperQuestionNumber', 'gateOverflowUrl'].includes(field)) delete updated.paperReference;
return updated;
}
return q;
}));
setIsDirty(true);
};

const handleOptionPaste = (id, e) => {
let pastedText = e.clipboardData.getData('text');
if (pastedText.includes(';') || pastedText.includes('#') || pastedText.includes('@')) {
e.preventDefault();
saveHistory();
pastedText = pastedText.replace(/\$\$/g, '$').replace(/\n(?:\s*\n)+/g, '\n');
let separator = ';';
if (pastedText.includes('#')) separator = '#';
else if (pastedText.includes('@')) separator = '@';
const parts = pastedText.split(separator);

setQuestions(questions.map((q, idx) => {
if (q.id === id) {
const expectedNum = idx + 1;

// AUTO-MAGIC IMAGE FIX: Catch semicolon pastes with IMG:optA
const autoReplaceOpt = (opt, letter) => {
if (opt && opt.match(/IMG:opt[a-d]/i)) {
return opt.replace(/IMG:opt[a-d]/i, `IMG:${expectedNum}${letter}`);
}
return opt;
};

return {
...q,
needsManualOptionFix: false,
optA: autoReplaceOpt(q.isCodeOptions ? formatCCode(parts[0]?.trim() || "") : formatOptionsIndent(parts[0]?.trim() || ""), 'a'),
optB: autoReplaceOpt(q.isCodeOptions ? formatCCode(parts[1]?.trim() || "") : formatOptionsIndent(parts[1]?.trim() || ""), 'b'),
optC: autoReplaceOpt(q.isCodeOptions ? formatCCode(parts[2]?.trim() || "") : formatOptionsIndent(parts[2]?.trim() || ""), 'c'),
optD: autoReplaceOpt(q.isCodeOptions ? formatCCode(parts[3]?.trim() || "") : formatOptionsIndent(parts[3]?.trim() || ""), 'd'),
correctOptions: [], natRange: null,
natAnswer: ""
};
}
return q;
}));
setIsDirty(true);
showToast(`Options auto-filled (split by ${separator}) and aligned!`);
}
};

  const handleFormatSingleLatexSpaces = (id) => {
    saveHistory();
    let hasChanges = false;
    const applyLatexFormatting = (str) => {
      if (!str || !/\$\s+\$/.test(str)) return str;
      let formattedText = str.replace(/\$[^$]+\$(?:\s+\$[^$]+\$)+/g, (match) => match.replace(/\$\s+\$/g, '$\n$'));
      return formattedText.replace(/([^\S\n]*)\n([^\S\n]*)/g, '\n').replace(/\n\.([A-Z])/g, '\n$1').replace(/\n{3,}/g, '\n\n').trim();
    };
    setQuestions(questions.map(q => {
      if (q.id === id) {
        const newText = applyLatexFormatting(q.text);
        const newCode = formatCCode(q.code);
        const newOptA = q.isCodeOptions ? formatCCode(q.optA) : formatOptionsIndent(applyLatexFormatting(q.optA));
        const newOptB = q.isCodeOptions ? formatCCode(q.optB) : formatOptionsIndent(applyLatexFormatting(q.optB));
        const newOptC = q.isCodeOptions ? formatCCode(q.optC) : formatOptionsIndent(applyLatexFormatting(q.optC));
        const newOptD = q.isCodeOptions ? formatCCode(q.optD) : formatOptionsIndent(applyLatexFormatting(q.optD));
        if (newText !== q.text || newCode !== q.code || newOptA !== q.optA || newOptB !== q.optB || newOptC !== q.optC || newOptD !== q.optD) hasChanges = true;
        return { ...q, text: newText, code: newCode, optA: newOptA, optB: newOptB, optC: newOptC, optD: newOptD };
      }
      return q;
    }));
    if (hasChanges) { setIsDirty(true); showToast("✨ Formatted Math, Indented Code & Options!"); }
    else { showToast("ℹ️ Everything looks formatted.", "info"); }
  };

const handleExportAllImages = async () => {
  // Send all questions (including blanks) so numbering stays perfectly aligned
  if (questions.length === 0) return showToast("❌ No questions to export!", "error");
  showToast("📸 Generating Image ZIP... Please wait.", "info");
  try {
    const response = await fetch('/api/export-images-zip', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, chapter, questions, contentWidth: imageTextWidth })
    });
    if (!response.ok) throw new Error("Image export failed.");
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${subject}_${chapter}_Images.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast("✅ Images exported successfully!");
  } catch (error) { 
    showToast("❌ Error generating Image ZIP.", "error"); 
  }
};

  const handleExportForAI = async () => {
    const validQs = questions.filter((q) => {
      if (q.isBlank) return false;

      // 1. Exclude questions with any image or diagram placeholder
      const hasImage = 
        (q.diagram && q.diagram !== "auto" && q.diagram.trim() !== "") ||
        (q.text && (q.text.includes("[DIAGRAM_PLACEHOLDER]") || q.text.includes("[IMG_"))) ||
        [q.optA, q.optB, q.optC, q.optD].some((opt) => opt && opt.includes("IMG:"));

      if (hasImage) return false;

      // 2. NEW: Exclude any questions that contain a code snippet
      if (q.code && q.code.trim() !== "") return false;

      // 3. Exclude very long questions (> 800 characters of text)
      const isTooLong = q.text && q.text.length > 800;

      if (isTooLong) return false;

      return true;
    });

    if (validQs.length === 0) return showToast("❌ No valid questions to export for AI!", "error");

    // The complete system prompt injected programmatically
    const systemPrompt = ``;

    const CHUNK_SIZE = 10; 
    const totalChunks = Math.ceil(validQs.length / CHUNK_SIZE);
    
    // Clean up subject/chapter names for a clean filename
    const cleanSubject = subject.replace(/^\d+\.\s*/, '').replace(/[^a-zA-Z0-9]/g, '_');
    const cleanChapter = chapter.replace(/^\d+\.\s*/, '').replace(/[^a-zA-Z0-9]/g, '_');

    showToast(`📦 Preparing ${totalChunks} file(s) for download...`, 'info');

    // Loop through the valid questions in chunks of 20
    for (let i = 0; i < totalChunks; i++) {
      const chunk = validQs.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
      let exportText = systemPrompt;
      
      chunk.forEach((q) => {
        // Replaced 'Q{number}.' with just 'Q.' 
        exportText += `Q. ${q.text.trim()}\n`;

        if (q.optA || q.optB || q.optC || q.optD) {
          let opts = [];
          if (q.optA) opts.push(`(A) ${q.optA.trim()}`);
          if (q.optB) opts.push(`(B) ${q.optB.trim()}`);
          if (q.optC) opts.push(`(C) ${q.optC.trim()}`);
          if (q.optD) opts.push(`(D) ${q.optD.trim()}`);
          exportText += `Options: ${opts.join("  ")}\n`;
        } else if (q.natAnswer) {
          exportText += `NAT Answer: ${q.natAnswer.trim()}\n`;
        }
        exportText += `\n`;
      });

      // Create and download the .txt file for this specific chunk
      const blob = new Blob([exportText], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      
      // Name files sequentially: e.g., AI_Prompt_OS_Part1_of_4.txt
      a.download = `${cleanSubject}_${i + 1}.txt`;
      
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      // Add a slight delay (500ms) to prevent the browser from blocking multiple automatic downloads
      if (i < totalChunks - 1) {
        await new Promise(resolve => setTimeout(resolve, 500));
      }
    }

    showToast(`🤖 Downloaded ${totalChunks} AI Prompt file(s) with ${validQs.length} total questions!`);
  };

  const clearWorkspace = () => {
    if (confirm("🚨 Are you sure you want to clear the screen?")) {
      saveHistory();
      setQuestions([]);
      setSyncedCount(0);
      setIsDirty(true);
      showToast("Workspace cleared.", "info");
    }
  };

  function buildImagePath(imageName, question) {
    return (question.syncedAssetSource && questionDiagramUrl({ ...question, subject, chapter }, imageName))
      || `/${[subject, chapter, `${imageName}${question.ext || '.png'}`].map(encodeURIComponent).join('/')}`;
  }

  const reportImageStatus = (imagePath, isError) => {
    setImageErrors((previous) => {
      if (isError === previous.has(imagePath)) return previous;
      const next = new Set(previous);
      if (isError) next.add(imagePath);
      else next.delete(imagePath);
      return next;
    });
  };

  const aptitudeChapter = subject === '13. General Aptitude' && chapter === '1. General Aptitude';
  const renderPreviewImage = (imageName, question, key, inline = false) => {
    const imagePath = buildImagePath(imageName, question);
    const isMissing = imageErrors.has(imagePath);
    if (inline) return <img key={key} src={imagePath} alt="Mathematical expression"
      onError={() => reportImageStatus(imagePath, true)} onLoad={() => reportImageStatus(imagePath, false)}
      style={{ maxWidth: '100%', maxHeight: '3em', verticalAlign: 'middle' }} />;
    const image = <img loading="lazy" decoding="async" src={`${imagePath}?t=${imgCacheBuster}`} onError={() => reportImageStatus(imagePath, true)} onLoad={() => reportImageStatus(imagePath, false)} alt="Question diagram" style={{ maxWidth: '100%', maxHeight: aptitudeChapter ? '360px' : '200px', verticalAlign: 'middle' }} />;
    return (
      <div key={key} style={{ border: `1px dashed ${isMissing ? '#f38ba8' : '#74c7ec'}`, padding: '10px', textAlign: 'center', margin: '10px 0' }}>
        {aptitudeChapter && !isMissing ? <a href={imagePath} target="_blank" rel="noopener noreferrer" aria-label="Open full-size question diagram" title="Open full-size question diagram">{image}</a> : image}
        {(!aptitudeChapter || isMissing) && <><br /><small style={{ color: isMissing ? '#f38ba8' : '#74c7ec' }}>{isMissing ? '⚠️ 404 NOT FOUND: ' : ''}{imagePath}</small></>}
      </div>
    );
  };

  const renderQuestionPreview = (question, imageList) => {
    const seenImages = new Set();
    const nodes = [];
    const tokens = (question.text || '').split(/(\[CODE\]|\[(?:IMG|MATH)_\d+\]|\[DIAGRAM_PLACEHOLDER\])/g);
    let containsCodeTag = false;

    tokens.forEach((token, index) => {
      if (token === '[CODE]') {
        containsCodeTag = true;
        if (question.code) nodes.push(<pre key={`code-${index}`} style={{ background: '#181825', padding: '10px', border: '1px solid #45475a', fontFamily: 'monospace', whiteSpace: 'pre-wrap', margin: '10px 0' }}>{question.code}</pre>);
        return;
      }
      const numberedImage = token.match(/^\[(?:IMG|MATH)_(\d+)\]$/);
      const imageIndex = numberedImage ? Number(numberedImage[1]) - 1 : (token === '[DIAGRAM_PLACEHOLDER]' ? 0 : -1);
      if (imageIndex >= 0) {
        const imageName = imageList[imageIndex];
        if (imageName) {
          seenImages.add(imageIndex);
          nodes.push(renderPreviewImage(imageName, question, `image-${index}`, token.startsWith('[MATH_')));
        }
        return;
      }
      if (token) nodes.push(<span key={`text-${index}`} style={{ whiteSpace: 'pre-wrap' }}>{token}</span>);
    });

    ['optA', 'optB', 'optC', 'optD', 'optE'].forEach(field => {
      for (const match of (question[field] || '').matchAll(/\[MATH_(\d+)\]/g)) seenImages.add(Number(match[1]) - 1);
    });
    imageList.forEach((imageName, index) => {
      if (!seenImages.has(index)) nodes.push(renderPreviewImage(imageName, question, `extra-image-${index}`));
    });

    return { content: nodes, containsCodeTag };
  };

  const renderOptionText = (optText, question) => {
    if (!optText) return null;
    if (/\[MATH_\d+\]/.test(optText)) return <ChapterMath text={optText}><MockOption question={{ ...question, subject, chapter }} text={optText} /></ChapterMath>;
    if (!optText.startsWith('IMG:')) return <ChapterMath text={optText}>{optText}</ChapterMath>;
    const imageName = optText.slice(4).trim();
    const imagePath = buildImagePath(imageName, question);
    const isMissing = imageErrors.has(imagePath);
    const image = <img loading="lazy" decoding="async" src={`${imagePath}?t=${imgCacheBuster}`} onError={() => reportImageStatus(imagePath, true)} onLoad={() => reportImageStatus(imagePath, false)} alt="Option diagram" style={{ maxWidth: 'calc(100% - 44px)', maxHeight: aptitudeChapter ? '160px' : '60px', height: 'auto', objectFit: 'contain', boxSizing: 'border-box', verticalAlign: 'middle', border: `2px solid ${isMissing ? '#f38ba8' : '#45475a'}`, borderRadius: '4px', marginLeft: '10px' }} />;
    if (!aptitudeChapter || isMissing) return image;
    return <a href={imagePath} target="_blank" rel="noopener noreferrer" aria-label="Open full-size option diagram" title="Open full-size option diagram" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>{image}</a>;
  };

  

  let filterMinIdx = -1;
  let filterMaxIdx = -1;
  if (filterYear !== 'All') {
      const yearIndices = questions.map((q, i) => (chapterQuestionYear(q) === filterYear && !q.isBlank ? i : -1)).filter(i => i !== -1);
      if (yearIndices.length > 0) {
          filterMinIdx = Math.min(...yearIndices);
          filterMaxIdx = Math.max(...yearIndices);
      }
  }

  const changeReviewView = (patch) => {
    const next = { previewOnly, previewColumns, ...patch };
    if (next.previewOnly !== previewOnly) setEditingIds(new Set());
    setPreviewOnly(next.previewOnly);
    setPreviewColumns(next.previewColumns);
    try { localStorage.setItem('gate-review-view', JSON.stringify(next)); } catch { /* Layout still changes for this visit. */ }
  };
  const toggleEditing = (id, editing) => setEditingIds(current => {
    const next = new Set(current);
    if (editing) next.add(id); else next.delete(id);
    return next;
  });
  const reviewableCount = questions.filter(q => !q.isBlank).length;
  const answeredCount = questions.filter(answerKeyComplete).length;
  const missingAnswerCount = reviewableCount - answeredCount;
  // Questions listed when a filter is chosen stay visible after you mark them, so a
  // card does not vanish mid-check. Choosing the filter again refreshes the list.
  const chooseAnswerFilter = (value) => {
    setAnswerFilter(value);
    setAnswerFilterIds(new Set(questions.filter(q => !q.isBlank && (value === 'missing' ? !answerKeyComplete(q) : answerKeyComplete(q))).map(q => q.id)));
  };
  const jumpToNextMissingAnswer = () => {
    const missing = orderedQuestions.flatMap(({ question, index }) => (!question.isBlank && !answerKeyComplete(question)) ? [index + 1] : []);
    if (!missing.length) return showToast('Every question has an answer key.', 'info');
    const shown = missing.filter(qNum => document.getElementById(`question-${qNum}`));
    if (!shown.length) return showToast('Questions without an answer key are hidden by your filters.', 'error');
    const rect = qNum => document.getElementById(`question-${qNum}`)?.getBoundingClientRect();
    // Continue after the last jump while it is on screen; otherwise from the first card on screen.
    const pivot = lastMissingJumpRef.current;
    const pivotRect = pivot ? rect(pivot) : null;
    const next = pivotRect && pivotRect.bottom > 0 && pivotRect.top < window.innerHeight && shown.includes(pivot)
      ? shown[(shown.indexOf(pivot) + 1) % shown.length] : shown.find(qNum => rect(qNum)?.bottom > 0) ?? shown[0];
    lastMissingJumpRef.current = next;
    jumpToSpecificQuestion(next, 'blank');
  };

  const jumpToSpecificQuestion = (qNum, type) => {
    const targetEl = document.getElementById(`question-${qNum}`);
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      
      const card = targetEl.querySelector('.question-card') || targetEl;
      card.style.transition = 'box-shadow 0.3s ease-in-out';
      
      // Use red for issues, yellow for blanks
      card.style.boxShadow = type === 'issue' ? '0 0 15px 5px #f38ba8' : '0 0 15px 5px #f9e2af';
      setTimeout(() => { card.style.boxShadow = 'none'; }, 1500);

      // Close the dropdowns
      setShowMissingDropdown(false);
      setShowBlankDropdown(false);
    } else {
      showToast(`Question ${qNum} is hidden by your active filters.`, "error");
    }
  };

  // Tab switch from the pinned bar: the editor may be scrolled far down, so another tab opens at its top.
  const openTabFromPinnedBar = (id) => {
    setActiveTab(id);
    if (id === 'editor') return;
    requestAnimationFrame(() => {
      const panel = document.getElementById(`panel-${id}`);
      if (panel) window.scrollTo({ top: Math.max(0, panel.getBoundingClientRect().top + window.scrollY - 90) });
    });
  };
  const renderSearchBox = () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: '5px', background: '#181825', border: '1px solid #74c7ec', borderRadius: '4px', padding: '0 5px' }}>
      <input type="text" aria-label="Search questions" placeholder="🔍 Search (Enter)" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} onKeyDown={handleSearchKeyDown} style={{ width: '130px', padding: '8px', border: 'none', background: 'transparent', color: '#cdd6f4', outline: 'none' }} />
      {searchQuery && (<span style={{ fontSize: '12px', color: '#a6adc8', fontWeight: 'bold', minWidth: '35px', textAlign: 'center' }}>{searchResults.length > 0 ? `${currentSearchIndex + 1}/${searchResults.length}` : '0/0'}</span>)}
      {searchResults.length > 0 && (
        <div style={{ display: 'flex', gap: '2px', borderLeft: '1px solid #45475a', paddingLeft: '5px', marginLeft: '2px' }}>
          <button type="button" onClick={handlePrevMatch} style={{ background: 'transparent', color: '#cdd6f4', border: 'none', cursor: 'pointer', padding: '0 4px', fontSize: '12px' }}>▲</button>
          <button type="button" onClick={handleNextMatch} style={{ background: 'transparent', color: '#cdd6f4', border: 'none', cursor: 'pointer', padding: '0 4px', fontSize: '12px' }}>▼</button>
        </div>
      )}
      {searchQuery && (<button type="button" onClick={() => { setSearchQuery(''); setSearchResults([]); setHasJumped(false); }} style={{ background: 'transparent', color: '#f38ba8', border: 'none', padding: '0 5px', cursor: 'pointer', fontWeight: 'bold', fontSize: '14px', marginLeft: '2px' }}>✕</button>)}
    </div>
  );
  const renderJumpForm = () => (
    <form onSubmit={handleJump} style={{ display: 'flex', gap: '5px' }}>
      <input type="number" name="jump" aria-label="Question number" min="1" max={questions.length || 1} placeholder="Q#" style={{ width: '55px', padding: '8px', borderRadius: '4px', border: '1px solid #45475a', background: '#181825', color: '#cdd6f4', textAlign: 'center', outline: 'none' }} />
      <button type="submit" style={{ background: '#89b4fa', color: '#11111b', border: 'none', padding: '8px 12px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>Go</button>
    </form>
  );
  const renderScrollButtons = () => <>
    <button onClick={forceRefreshPreview} style={{ background: '#a6e3a1', color: '#11111b', border: 'none', padding: '8px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '16px' }} title="Force Refresh Preview">🔄</button>
    <button onClick={scrollToTop} style={{ background: '#45475a', color: '#cdd6f4', border: 'none', padding: '8px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '16px' }} title="Scroll to top">⬆️</button>
    <button onClick={scrollToBottom} style={{ background: '#45475a', color: '#cdd6f4', border: 'none', padding: '8px 12px', borderRadius: '4px', cursor: 'pointer', fontSize: '16px' }} title="Scroll to bottom">⬇️</button>
  </>;
  const renderOrderSelect = () => <select aria-label="Sort by year" value={questionOrder} onChange={event => setQuestionOrder(event.target.value)}>
    <option value="chapter">Chapter order</option>
    <option value="year-asc">Year · Oldest first</option>
    <option value="year-desc">Year · Newest first</option>
  </select>;
  const renderReviewControls = (compact) => <>
    <div className={styles.segmented} role="group" aria-label="Layout">
      <button type="button" aria-pressed={!previewOnly} onClick={() => changeReviewView({ previewOnly: false })}>{compact ? 'Editor' : 'Editor + preview'}</button>
      <button type="button" aria-pressed={previewOnly} onClick={() => changeReviewView({ previewOnly: true })}>Preview only</button>
    </div>
    {previewOnly && <div className={styles.segmented} role="group" aria-label="Cards per row">
      {[1, 2].map(count => <button key={count} type="button" aria-pressed={previewColumns === count} onClick={() => changeReviewView({ previewColumns: count })}>{compact ? `${count}×` : `${count} per row`}</button>)}
    </div>}
    <label className={styles.reviewFilter}>{!compact && 'Show'}<select aria-label="Filter by answer key" value={answerFilter} onChange={e => chooseAnswerFilter(e.target.value)}>
      <option value="all">All questions</option>
      <option value="missing">Missing answer ({missingAnswerCount})</option>
      <option value="answered">Answer recorded ({answeredCount})</option>
    </select></label>
    <button type="button" className={styles.reviewNext} disabled={!missingAnswerCount} onClick={jumpToNextMissingAnswer}>{compact ? 'Next missing ↓' : 'Next missing answer ↓'}</button>
    <span className={styles.reviewProgress} title="Questions with a recorded answer, a review flag, or subjective type">
      {!compact && <span className={styles.reviewMeter}><span style={{ width: `${reviewableCount ? Math.round(answeredCount / reviewableCount * 100) : 0}%` }} /></span>}
      <strong>{answeredCount}/{reviewableCount}</strong> {compact ? 'keys' : 'answer keys'}
    </span>
    <span className={styles.reviewSave}>{!isDirty ? '✅ Saved' : !databaseState?.baseline || ['paused', 'confirm', 'error'].includes(autosave.status.state) ? <button type="button" className={styles.primary} onClick={() => saveNow()} disabled={isReviving || isSaving}>{isSaving ? 'Saving…' : 'Save to database'}</button> : '💾 Saving…'}</span>
  </>;

  return (
    <main className={styles.workspace}>
      {toast && (
        <div style={{
          position: 'fixed', bottom: '30px', right: '30px',
          background: toast.type === 'error' ? '#f38ba8' : toast.type === 'info' ? '#89b4fa' : '#a6e3a1',
          color: '#11111b', padding: '15px 25px', borderRadius: '8px', zIndex: 9999, fontWeight: 'bold', boxShadow: '0 8px 15px rgba(0,0,0,0.5)', transition: 'all 0.3s ease-in-out'
        }} role="status" aria-live="polite">{toast.message}</div>
      )}
      
      {isReviving && (
        <div style={{
          position: 'fixed', top: '0', left: '0', width: '100%', height: '100%', background: 'rgba(17, 17, 27, 0.85)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 9999, backdropFilter: 'blur(4px)'
        }}>
          <div style={{ background: '#1e1e2e', color: '#a6e3a1', padding: '40px 60px', borderRadius: '12px', fontSize: '32px', fontWeight: 'bold', border: '2px solid #a6e3a1', boxShadow: '0 0 30px rgba(166, 227, 161, 0.3)' }}>🔄 Reviving Database...</div>
        </div>
      )}

      <header className={styles.heading}>
        <div><p className={styles.eyebrow}>G4Gate · Creator workspace</p><h1>From question to publication.</h1><p className={styles.subtitle}>Edit your PYQs, prepare PDFs, and create your next YouTube upload.</p></div>
        <nav className={styles.practiceLinks} aria-label="PYQ practice">
          <Link href="/yearwise" className={`${styles.practiceLink} ${styles.yearwiseLink}`} target="_blank">
            <span className={styles.practiceIcon} aria-hidden="true">▦</span>
            <span><strong>Year-wise practice</strong><small>Practice full GATE CS &amp; IT papers.</small></span>
            <span className={styles.practiceArrow} aria-hidden="true">↗</span>
          </Link>
          <Link href="/subjectwiseallque" className={styles.practiceLink} target="_blank">
            <span className={styles.practiceIcon} aria-hidden="true">▤</span>
            <span><strong>All questions by subject</strong><small>Browse unique questions across chapters and export any range.</small></span>
            <span className={styles.practiceArrow} aria-hidden="true">↗</span>
          </Link>
          <Link href="/topicwise" className={styles.practiceLink} target="_blank">
            <span className={styles.practiceIcon} aria-hidden="true">☷</span>
            <span><strong>Topic-wise PYQs</strong><small>Browse and download Computer Networks questions by chapter.</small></span>
            <span className={styles.practiceArrow} aria-hidden="true">↗</span>
          </Link>
        </nav>
        <nav className={styles.links} aria-label="Workspace tools"><Link href="/course-outline" target="_blank">Import course outline ↗</Link><Link href="/gatemock" target="_blank">GATE Mock ↗</Link><Link href="/gatemock/admin" target="_blank">Paper coverage ↗</Link><Link href="/scraper" target="_blank">Scraper ↗</Link><Link href="/scraped-view" target="_blank">Scraped questions ↗</Link><Link href="/status" target="_blank">Chapter status ↗</Link><Link href="/pdf-tracker" target="_blank">PDF tracker ↗</Link><Link href="/gateyearpaperpdf" target="_blank">Year paper prompts ↗</Link><Link href="/gatetopicanswers" target="_blank">Topic answer prompts ↗</Link><Link href="/diagram-maker" target="_blank">Diagram studio ↗</Link><Link href="/kmap-maker" target="_blank">K-Map studio ↗</Link></nav>
      </header>
      <section className={styles.chapterBar} aria-label="Current chapter">
        <div style={{ flex: '1 1 200px' }}>
          <label htmlFor="workspace-subject">Subject</label>
          <select id="workspace-subject" value={subject} onChange={handleSubjectChange} disabled={isReviving || isSaving} style={{ cursor: 'pointer', width: '100%' }}>
            {availableSubjects.map(sub => <option key={sub} value={sub}>{sub}</option>)}
          </select>
        </div>
        
        <div style={{ flex: '1 1 200px' }}>
          <label htmlFor="workspace-chapter">Chapter</label>
          <select id="workspace-chapter" value={chapter} onChange={handleChapterChange} disabled={isReviving || isSaving} style={{ cursor: 'pointer', width: '100%' }}>
            {GATE_SYLLABUS[subject].map(chap => <option key={chap} value={chap}>{chap}</option>)}
          </select>
        </div>

        <div className={styles.databaseControls}>
          <label htmlFor="workspace-question-limit">Questions to load</label>
          <div className={styles.loadActions}>
            <select id="workspace-question-limit" value={questionLimit} onChange={e => setQuestionLimit(e.target.value)} disabled={isReviving || isSaving}>
              {QUESTION_LOAD_OPTIONS.map(count => <option key={count} value={count}>{count === 'all' ? 'All questions' : `${count} questions`}</option>)}
            </select>
            <button id="workspace-load-database" onClick={() => loadFromMongoDB(subject, chapter)} disabled={isReviving || isSaving}>Load Database</button>
          </div>
        </div>

        <div className={styles.sync}>
          {questions.length === 0 && !isDirty ? (<span style={{ color: '#a6adc8', fontWeight: 'bold' }}>{databaseState ? 'No questions in this chapter' : 'Click Load Database to load questions'}</span>) : !databaseState?.baseline ? (<span style={{ color: '#f9e2af', fontWeight: 'bold' }}>⚠️ Unsaved — click Save to database once; after that every change saves automatically.</span>)
            : autosave.status.state === 'paused' ? (<span style={{ color: '#f38ba8', fontWeight: 'bold' }}>⚠️ Autosave paused: {autosave.status.message}</span>)
            : autosave.status.state === 'confirm' ? (<span style={{ color: '#f9e2af', fontWeight: 'bold' }}>⚠️ This change removes {autosave.status.removed} questions from the database. Click Save to database to confirm.</span>)
            : autosave.status.state === 'error' ? (<span style={{ color: '#f9e2af', fontWeight: 'bold' }}>⚠️ {autosave.status.message}</span>)
            : (isDirty || autosave.status.state === 'saving') ? (<span style={{ color: '#89b4fa', fontWeight: 'bold' }}>💾 Saving changes…</span>)
            : (<span style={{ color: '#a6e3a1', fontWeight: 'bold' }}>✅ All changes saved automatically{databaseState.totalQuestions > databaseState.loadedCount ? ` · ${databaseState.loadedCount} of ${databaseState.totalQuestions} loaded` : ''}</span>)}
          {databaseState && <p className={styles.loadStatus} role="status">{databaseState.loadedCount} of {databaseState.totalQuestions} database questions loaded</p>}
          {databaseState && databaseState.loadedCount < databaseState.totalQuestions && <button className={styles.loadMore} disabled={isReviving || isSaving} onClick={() => loadFromMongoDB(subject, chapter, { append: true })}>{questionLimit === 'all' ? 'Load remaining questions' : `Load ${Math.min(Number(questionLimit), databaseState.totalQuestions - databaseState.loadedCount)} more`}</button>}
          
          <div style={{ display: 'flex', justifyContent: 'center', gap: '15px', flexWrap: 'wrap', marginTop: '5px' }}>
              {missingIndices.length > 0 && (
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => {
                      setShowMissingDropdown(prev => !prev);
                      setShowBlankDropdown(false); // Close the other dropdown
                    }}
                    style={{ background: '#f38ba8', color: '#11111b', border: 'none', padding: '4px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                  >
                    ⚠️ {missingIndices.length} Issues ▼
                  </button>

                  {showMissingDropdown && (
                    <div style={{ position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: '8px', background: '#181825', border: '1px solid #45475a', borderRadius: '6px', padding: '8px', width: '170px', maxHeight: '200px', overflowY: 'auto', zIndex: 1000, boxShadow: '0 8px 15px rgba(0,0,0,0.5)' }}>
                      <div style={{ fontSize: '11px', color: '#a6adc8', marginBottom: '8px', textAlign: 'center', fontWeight: 'bold' }}>Jump to Image Issue</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                        {missingIndices.map(qNum => (
                          <button 
                            key={`miss-${qNum}`} 
                            onClick={() => jumpToSpecificQuestion(qNum, 'issue')} 
                            style={{ background: '#313244', color: '#f38ba8', border: '1px solid #45475a', borderRadius: '4px', padding: '4px 0', fontSize: '12px', cursor: 'pointer', textAlign: 'center' }}
                          >
                            Q{qNum}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {blankIndices.length > 0 && (
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => {
                      setShowBlankDropdown(prev => !prev);
                      setShowMissingDropdown(false); // Close the other dropdown
                    }}
                    style={{ background: '#f9e2af', color: '#11111b', border: 'none', padding: '4px 10px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '12px' }}
                  >
                    🔲 {blankIndices.length} Blanks ▼
                  </button>

                  {showBlankDropdown && (
        <div style={{ position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: '8px', background: '#181825', border: '1px solid #45475a', borderRadius: '6px', padding: '12px', width: '320px', maxHeight: '450px', overflowY: 'auto', zIndex: 1000, boxShadow: '0 8px 15px rgba(0,0,0,0.5)' }}>
          
          {/* Quick Paste Area */}
          <div style={{ marginBottom: '15px', borderBottom: '1px solid #45475a', paddingBottom: '15px' }}>
            <div style={{ fontSize: '11px', color: '#a6adc8', marginBottom: '8px', textAlign: 'center', fontWeight: 'bold' }}>⚡ Bulk Fill Blanks (In Order)</div>
            <textarea 
              value={blankBulkText}
              onChange={(e) => setBlankBulkText(e.target.value)}
              placeholder="Paste multiple QUESTION: ... OPTIONS: ... here to fill blanks chronologically."
              style={{ width: '100%', minHeight: '80px', background: '#11111b', color: '#cdd6f4', border: '1px solid #45475a', borderRadius: '4px', padding: '8px', fontSize: '11px', resize: 'vertical', outline: 'none' }}
            />
            <button 
              onClick={handleBulkBlankFill}
              style={{ width: '100%', background: '#a6e3a1', color: '#11111b', fontWeight: 'bold', border: 'none', borderRadius: '4px', padding: '8px', marginTop: '8px', cursor: 'pointer', fontSize: '12px' }}
            >
              ⚡ Fill Available Blanks
            </button>
          </div>

          <div style={{ fontSize: '11px', color: '#a6adc8', marginBottom: '8px', textAlign: 'center', fontWeight: 'bold' }}>Jump to Blank</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
            {blankIndices.map(qNum => {
               // Check if the question was just filled during this session
               const isFilled = questions[qNum - 1]._justFilled;
               return (
                 <button 
                   key={`blank-${qNum}`} 
                   onClick={() => jumpToSpecificQuestion(qNum, 'blank')} 
                   style={{ 
                     background: isFilled ? '#a6e3a1' : '#313244', 
                     color: isFilled ? '#11111b' : '#f9e2af', 
                     border: `1px solid ${isFilled ? '#a6e3a1' : '#45475a'}`, 
                     borderRadius: '4px', padding: '6px 0', fontSize: '12px', cursor: 'pointer', textAlign: 'center', fontWeight: isFilled ? 'bold' : 'normal'
                   }}
                   title={isFilled ? "Filled! Waiting for Save/Lock" : "Empty Blank"}
                 >
                   Q{qNum}
                 </button>
               );
            })}
          </div>
        </div>
      )}
                </div>
              )}
            </div>
        </div>
        <button className={styles.primary} onClick={() => saveNow()} disabled={isReviving || isSaving} title="Changes save automatically. This sends anything pending right now.">{isSaving ? 'Saving…' : 'Save to database'}</button>
      </section>
      <div className={`${styles.tabs} ${activeTab === 'editor' && toolsCompact ? styles.tabsReleased : ''}`} role="tablist" aria-label="Workspace view">
        {WORKSPACE_TABS.map(([id, title]) => <button key={id} id={`tab-${id}`} role="tab" aria-selected={activeTab === id} aria-controls={`panel-${id}`} onClick={() => setActiveTab(id)}>{title}</button>)}
      </div>
      <section id="panel-pdf" role="tabpanel" aria-labelledby="tab-pdf" hidden={activeTab !== 'pdf'}>
        <div className={styles.sectionTitle}><div><h2>Create your PDF</h2><p>Choose questions, pick a look and export.</p></div></div>
        <PdfExportPanel key={`${subject}|${chapter}`} payload={{ subject, chapter, questions, pdfSettings }} settingsValid={pdfSettingsValid} active={activeTab === 'pdf'} settingsControls={<PdfSettingsPanel settings={pdfSettings} onChange={setPdfSettings} onValidityChange={setPdfSettingsValid} />} />
      </section>
      <section id="panel-youtube" role="tabpanel" aria-labelledby="tab-youtube" hidden={activeTab !== 'youtube'}>
        <div className={styles.sectionTitle}><div><h2>YouTube studio</h2><p>Prepare your upload data and question images for this chapter.</p></div></div>
        <YouTubeStudio ref={youtubeStudioRef} key={`youtube-${subject}|${chapter}`} subject={subject} chapter={chapter} questions={questions} notify={showToast} active={activeTab === 'youtube'}>
          <details className={styles.panel}><summary>Question image export</summary><p className={styles.subtitle}>Download the original question-card images for this chapter.</p><label>Question text width: {imageTextWidth}%<input type="range" min="40" max="100" value={imageTextWidth} onChange={e => setImageTextWidth(Number(e.target.value))} /></label><button style={{ background: '#89dceb' }} onClick={handleExportAllImages}>Question images ZIP</button></details>
        </YouTubeStudio>
      </section>
      <section id="panel-editor" role="tabpanel" aria-labelledby="tab-editor" hidden={activeTab !== 'editor'}>
        <div className={styles.compactDock}>
          <div className={styles.compactBar} role="toolbar" aria-label="Pinned editor tools" hidden={!toolsCompact}>
            <select aria-label="View year" value={filterYear} onChange={(e) => setFilterYear(e.target.value)}>
              {availableYears.map(y => <option key={y} value={y}>{y === 'All' ? 'All years' : y}</option>)}
            </select>
            {questions.length > 0 && renderOrderSelect()}
            {renderSearchBox()}
            {renderJumpForm()}
            {renderScrollButtons()}
            <div className={styles.compactTabs} role="group" aria-label="Workspace view">
              {WORKSPACE_TABS.map(([id, title]) => <button key={id} type="button" aria-current={activeTab === id ? 'page' : undefined} onClick={() => openTabFromPinnedBar(id)}>{title}</button>)}
            </div>
            {questions.length > 0 && <>
              <span className={styles.compactDivider} aria-hidden="true" />
              {renderReviewControls(true)}
            </>}
          </div>
        </div>
        <div ref={toolsRef}>
        <div className={styles.toolbar}>
        <div style={{ flex: '1 1 120px' }}>
          <label style={{ marginTop: 0 }}>View year</label>
          <select aria-label="Filter editor by year" value={filterYear} onChange={(e) => setFilterYear(e.target.value)} style={{ cursor: 'pointer', width: '100%' }}>
            {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        {questions.length > 0 && <label className={styles.yearOrder}>Sort by year{renderOrderSelect()}</label>}

        {/* --- NEW: LOCK VISIBILITY TOGGLES --- */}
        <div style={{ flex: '1 1 150px', display: 'flex', flexDirection: 'column', gap: '5px', background: '#181825', padding: '5px 10px', borderRadius: '6px', border: '1px solid #45475a' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: '#cdd6f4', cursor: 'pointer', margin: 0 }}>
            <input type="checkbox" checked={hideBulkLocked} onChange={(e) => setHideBulkLocked(e.target.checked)} />
            Hide Bulk Locked
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12px', color: '#cdd6f4', cursor: 'pointer', margin: 0 }}>
            <input type="checkbox" checked={hidePosLocked} onChange={(e) => setHidePosLocked(e.target.checked)} />
            Hide Pos Locked
          </label>
        </div>


          <div className={styles.tools}>          <div style={{ display: 'flex', gap: '5px', marginLeft: 'auto' }}>
            <form onSubmit={handleLock} style={{ display: 'flex', gap: '5px', marginRight: '10px' }}>
              <input type="number" min="0" max={questions.length} ref={lockInputRef} placeholder="Bulk Lock #" title="Bulk lock questions 1 through N" style={{ width: '80px', padding: '8px', borderRadius: '4px', border: '1px solid #f9e2af', background: '#181825', color: '#cdd6f4', textAlign: 'center', outline: 'none' }} />
              <button type="submit" disabled={isReviving || isSaving} style={{ background: '#f9e2af', color: '#11111b', border: 'none', padding: '8px 12px', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}>🔒 Lock</button>
            </form>
            
            {renderSearchBox()}
            {renderJumpForm()}
            {renderScrollButtons()}
          </div></div>
          <details className={styles.advanced}><summary>More editor actions</summary><div><button onClick={handleUndo} disabled={!history.length}>Undo last edit</button><button style={{ background: '#f9e2af' }} onClick={handleExportForAI}>Export for AI</button><button className="btn-clear" onClick={clearWorkspace}>Clear workspace</button></div></details>
        </div>
        {questions.length > 0 && <div className={styles.reviewBar} role="group" aria-label="Answer review">
          {renderReviewControls(false)}
        </div>}
        </div>
        {!questions.length && <div className={styles.empty}><h2>Your chapter starts here</h2><p>Choose a subject, chapter, and question count above, then click Load Database. You can also paste questions below to start editing.</p><a href="#paste_section" style={{ color: '#89b4fa' }}>Add questions ↓</a></div>}
      <div id="questions_container" className={previewOnly && previewColumns === 2 ? styles.reviewGrid : undefined}>
        {orderedQuestions.map(({ question: q, index: idx }) => {
          const qNum = idx + 1;
          const isBulkLocked = idx < lockCount;

          // --- NEW: RENDER FILTER LOGIC ---
          // 1. Check Year Filter
          if (filterYear !== 'All') {
            if (q.isBlank) {
              // ✅ CHANGED: Show blank if it's within (or immediately adjacent to) the filtered year's range.
              // Extending by +/- 1 so a blank right before the first or right after the last question is visible.
              const isNearYear = filterMinIdx !== -1 && (idx >= filterMinIdx - 1 && idx <= filterMaxIdx + 1);
              if (!isNearYear) return null;
            } else if (chapterQuestionYear(q) !== filterYear) {
              return null;
            }
          }
          // 2. Check Lock Filters
          if (hideBulkLocked && isBulkLocked) return null;
          if (hidePosLocked && q.isPosLocked) return null;
          // 3. Check Answer-Key Filter
          if (answerFilter !== 'all') {
            if (q.isBlank) return null;
            const matches = answerFilter === 'missing' ? !answerKeyComplete(q) : answerKeyComplete(q);
            if (!matches && !answerFilterIds.has(q.id)) return null;
          }

          // Preview-only mode shows compact cards; Edit opens the full editor for one question.
          const isEditing = !previewOnly || editingIds.has(q.id);
          const doneEditingButton = previewOnly && <button type="button" onClick={() => toggleEditing(q.id, false)} style={{ background: '#a6e3a1', color: '#11111b', padding: '4px 10px', fontSize: '12px' }} title="Close the editor and return to the compact preview">✓ Done editing</button>;

          if (q.isBlank && !isEditing) {
            return (
              <div key={q.id} id={`question-${qNum}`} className={styles.reviewBlank} style={{ scrollMarginTop: '160px' }}>
                <span>{(isBulkLocked || q.isPosLocked) && '🔒 '}<strong>Q{qNum}</strong> · Blank placeholder</span>
                <span className={styles.reviewActions}>
                  <button type="button" className={styles.reviewEdit} onClick={() => toggleEditing(q.id, true)}>✏️ Fill / edit</button>
                  <button type="button" disabled={isBulkLocked} onClick={() => addBlankAt(idx)}>＋ Blank above</button>
                </span>
              </div>
            );
          }

          if (q.isBlank) {
            return (
              <div key={q.id} id={`question-${qNum}`} style={{ scrollMarginTop: '160px', opacity: isBulkLocked ? 0.85 : 1, gridColumn: '1 / -1' }}>
                <div style={{ textAlign: 'center', margin: '5px 0 10px 0', display: 'flex', justifyContent: 'center', gap: '10px' }}>
                  <button className="btn-autofill" disabled={isBulkLocked} onClick={() => addBlankAt(idx)} style={{ background: '#89b4fa', color: '#11111b', padding: '4px 12px', fontSize: '12px' }}>➕ Insert Blank Above</button>
                </div>
                <div style={{ padding: '15px', border: '2px dashed #a6adc8', background: '#181825', borderRadius: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <h3 style={{ margin: 0, color: '#a6adc8' }}>{isBulkLocked || q.isPosLocked ? "🔒 " : ""}Question {qNum} (Blank Placeholder)</h3>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      {doneEditingButton}
                      <button className="btn-export" disabled={isBulkLocked} style={{ background: q.isPosLocked ? '#f9e2af' : '#45475a', color: q.isPosLocked ? '#11111b' : '#cdd6f4', padding: '4px 10px', fontSize: '12px' }} onClick={() => togglePosLock(q.id)} title={q.isPosLocked ? "Unlock Position" : "Lock Position"}>
                        {q.isPosLocked ? '🔓 Pos Locked' : '🔒 Lock Pos'}
                      </button>
                      <button className="btn-clear" disabled={isBulkLocked} onClick={() => removeQuestionCompletely(q.id)} title="Deletes completely and shifts everything below UP" style={{ padding: '4px 10px', fontSize: '12px', background: '#f38ba8', color: '#11111b' }}>🗑️ Delete Completely</button>
                    </div>
                  </div>
                  <textarea
                    value={q.tempPaste || ''}
                    onChange={(e) => updateQ(q.id, 'tempPaste', e.target.value)}
                    placeholder="⚡ Quick Paste: Paste QUESTION: ... OPTIONS: ... here to fill this blank"
                    style={{ width: '100%', minHeight: '60px', background: '#11111b', color: '#cdd6f4', border: '1px solid #45475a', padding: '10px', borderRadius: '4px', outline: 'none' }}
                    disabled={isBulkLocked}
                  />
                  <button className="btn-autofill" disabled={isBulkLocked || !q.tempPaste} onClick={() => handleBlankPaste(idx, q.tempPaste)} style={{ marginTop: '10px', padding: '6px 15px', background: '#a6e3a1', color: '#11111b', fontWeight: 'bold', borderRadius: '4px', border: 'none', cursor: (isBulkLocked || !q.tempPaste) ? 'not-allowed' : 'pointer' }}>
                    ⚡ Extract & Fill Blank
                  </button>
                </div>
              </div>
            );
          }

          const imageList = q.diagram ? q.diagram.split(',').map(s => s.trim()).filter(Boolean) : [];
          const hasOptions = q.optA || q.optB || q.optC || q.optD || q.optE;
          const syncButton = canSync && <QuestionSyncButton label={`Q${qNum}`}
            disabled={!databaseState?.updatedAt || !databaseState?.baseline || isDirty || isReviving || isSaving}
            onClick={() => setSyncSource({ kind: 'chapter', subject, chapter, position: idx, id: String(q.id ?? ''), revision: databaseState.updatedAt })} />;
          const permalink = databaseState?.baseline && idx < databaseState.loadedCount && !isDirty
            ? <QuestionLink href={chapterQuestionHref('dashboard', { subject, chapter, position: idx }, q)}
                label={`Q${qNum} in Dashboard`} />
            : null;
          const preview = renderQuestionPreview(q, imageList);
          const updateAnswer = patch => {
            const typeChanged = patch.questionType && patch.questionType !== q.questionType;
            const next = { ...q, ...patch };
            if (typeChanged || Object.hasOwn(patch, 'correctOptions')) delete next.acceptedOptionSets;
            if (typeChanged || Object.hasOwn(patch, 'natAnswer') || Object.hasOwn(patch, 'natRange')) delete next.acceptedNatRanges;
            setQuestions(current => current.map(item => item.id === q.id ? next : item));
            setIsDirty(true);
          };
          const previewMeta = questionHeaderLabel(q);
          const previewLinks = <>
            {safeSolutionUrl(q.solutionUrl) && <a href={safeSolutionUrl(q.solutionUrl)} target="_blank" rel="noopener noreferrer" style={{ color: '#89dceb' }}>Watch video solution ↗</a>}
            {safeGateOverflowUrl(q.gateOverflowUrl) && <a href={safeGateOverflowUrl(q.gateOverflowUrl)} target="_blank" rel="noopener noreferrer" style={{ color: '#a6e3a1' }}>GateOverflow solution ↗</a>}
          </>;
          const previewMain = <>
            <ChapterMath text={q.text} as="div"><div>{preview.content}</div></ChapterMath>

            {q.code && !preview.containsCodeTag && <div style={{ background: '#181825', padding: '10px', border: '1px solid #45475a', fontFamily: 'monospace', whiteSpace: 'pre-wrap', margin: '10px 0' }}>{q.code}</div>}

            <PreviewAnswerKey
              question={q}
              disabled={isBulkLocked}
              hasOptions={Boolean(hasOptions)}
              isTwoCol={q.optLayout === '2col' || (q.optLayout !== '1col' && shouldUseTwoCols(q))}
              renderOption={letter => renderOptionText(q[`opt${letter}`], q)}
              onChange={updateAnswer}
            />
          </>;
          const inlinePasteBox = (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', background: '#181825', padding: '15px', borderRadius: '8px', border: '1px dashed #cba6f7', width: '80%', margin: '0 auto 10px' }}>
              <textarea value={inlinePasteText} onChange={(e) => setInlinePasteText(e.target.value)} placeholder="Paste QUESTION: ... OPTIONS: ... here to displace and insert at this index" style={{ width: '100%', minHeight: '80px' }}></textarea>
              <div>
                <button onClick={() => handleInlinePaste(idx)} style={{ background: '#a6e3a1', padding: '6px 15px', fontWeight: 'bold', color: '#11111b', borderRadius: '4px', border: 'none', cursor: 'pointer' }}>⚡ Extract & Insert Here</button>
                <button onClick={() => setActivePasteIndex(null)} style={{ background: '#f38ba8', padding: '6px 15px', fontWeight: 'bold', color: '#11111b', borderRadius: '4px', marginLeft: '10px', border: 'none', cursor: 'pointer' }}>Cancel</button>
              </div>
            </div>
          );

          if (!isEditing) {
            const insertLocked = isBulkLocked || q.isPosLocked;
            return (
              <div key={q.id} id={`question-${qNum}`} className={`${styles.reviewItem} ${styles.deferredCard}`} style={{ scrollMarginTop: '160px', gridColumn: activePasteIndex === idx ? '1 / -1' : undefined }}>
                {activePasteIndex === idx && inlinePasteBox}
                <article className={`${styles.reviewCard} ${answerKeyComplete(q) ? styles.reviewDone : styles.reviewMissing}`} style={{ opacity: isBulkLocked ? 0.85 : 1 }}>
                  <header className={styles.reviewHeader}>
                    <strong className={styles.reviewNumber}>{(isBulkLocked || q.isPosLocked) && '🔒 '}Q{qNum}</strong>
                    <span className={styles.reviewMeta}>{previewMeta}</span>
                    {previewLinks}
                    <span className={styles.reviewActions}>
                      {permalink}
                      <button type="button" className={styles.reviewEdit} onClick={() => toggleEditing(q.id, true)} title="Open the full editor for this question">✏️ Edit</button>
                      {syncButton}
                      <button type="button" disabled={insertLocked} onClick={() => setActivePasteIndex(idx)} title={insertLocked ? 'Locked' : 'Paste new questions above this one'}>⚡ Paste above</button>
                      <button type="button" disabled={insertLocked} onClick={() => addBlankAt(idx)} title={insertLocked ? 'Locked' : 'Insert an empty placeholder above this one'}>＋ Blank above</button>
                    </span>
                  </header>
                  {q.needsManualOptionFix && <p className={styles.reviewWarning}>Options need a manual fix — click Edit.</p>}
                  <div className={styles.reviewBody}>{previewMain}</div>
                </article>
              </div>
            );
          }

          return (
            <div key={q.id} id={`question-${qNum}`} className={styles.deferredEditor} style={{ scrollMarginTop: '160px', opacity: isBulkLocked ? 0.85 : 1, gridColumn: '1 / -1' }}>
              <div style={{ textAlign: 'center', margin: '5px 0 10px 0', display: 'flex', justifyContent: 'center', gap: '10px' }}>
                {activePasteIndex === idx ? (
                  inlinePasteBox
                ) : (
                  <>
                    <button className="btn-autofill" disabled={isBulkLocked || q.isPosLocked} style={{ padding: '4px 12px', fontSize: '12px', background: '#45475a', color: '#cdd6f4', opacity: (isBulkLocked || q.isPosLocked) ? 0.5 : 1, cursor: (isBulkLocked || q.isPosLocked) ? 'not-allowed' : 'pointer' }} onClick={() => setActivePasteIndex(idx)}>⚡ Quick Paste Flow Here</button>
                    <button className="btn-autofill" disabled={isBulkLocked || q.isPosLocked} onClick={() => addBlankAt(idx)} style={{ background: '#89b4fa', color: '#11111b', padding: '4px 12px', fontSize: '12px', opacity: (isBulkLocked || q.isPosLocked) ? 0.5 : 1, cursor: (isBulkLocked || q.isPosLocked) ? 'not-allowed' : 'pointer' }}>➕ Insert Blank Above</button>
                  </>
                )}
              </div>
              
              <div className="card question-card" style={{
                display: 'flex',
                border: q.needsManualOptionFix ? '2px dashed #f38ba8' : ((isBulkLocked || q.isPosLocked) ? '1px solid #f9e2af' : 'none'),
                backgroundColor: q.needsManualOptionFix ? 'rgba(243, 139, 168, 0.05)' : 'transparent'
              }}>
                <div className="half-width">
                  {q.needsManualOptionFix && (
                    <div style={{ background: '#f38ba8', color: '#11111b', padding: '8px 12px', borderRadius: '4px', fontWeight: 'bold', fontSize: '13px', marginBottom: '15px' }}>
                      ⚠️ Detected &gt;4 Semicolons! Kept raw in Box A to prevent cutoff.
                      Change separators to # and Paste it back in Box A to split correctly!
                    </div>
                  )}
                  
                  <div className="q-header" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px', alignItems: 'center' }}>
                    <div>
                      <h3 style={{ margin: 0, color: (isBulkLocked || q.isPosLocked) ? '#f9e2af' : '#a6e3a1', display: 'inline-block' }}>
                        {(isBulkLocked || q.isPosLocked) && "🔒 "}Question {qNum}
                      </h3>
                      <button className="btn-export" style={{ background: '#f9e2af', color: '#11111b', padding: '4px 10px', marginLeft: '10px', fontSize: '12px' }} onClick={() => youtubeStudioRef.current?.copyQuestion(q.id)}>📋 Copy for YT</button><button style={{ background: '#30384e', color: '#cdd6f4', padding: '4px 10px', fontSize: '12px' }} onClick={() => { youtubeStudioRef.current?.openQuestion(q.id); setActiveTab('youtube'); scrollToTop(); }}>Edit YouTube copy ↗</button>
                      <button className="btn-export" disabled={isBulkLocked} style={{ background: '#f5a97f', color: '#11111b', padding: '4px 10px', marginLeft: '10px', fontSize: '12px', opacity: isBulkLocked ? 0.5 : 1, cursor: isBulkLocked ? 'not-allowed' : 'pointer' }} onClick={() => handleFormatSingleLatexSpaces(q.id)} title="Format Math Spacing">✨ Format $ $</button>
                      {doneEditingButton}
                    </div>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {permalink}
                      {syncButton}
                      <button
                        className="btn-export"
                        disabled={isBulkLocked}
                        style={{ background: q.isPosLocked ? '#f9e2af' : '#45475a', color: q.isPosLocked ? '#11111b' : '#cdd6f4', padding: '4px 10px', fontSize: '12px', cursor: isBulkLocked ? 'not-allowed' : 'pointer' }}
                        onClick={() => togglePosLock(q.id)}
                        title={q.isPosLocked ? "Unlock Position" : "Lock Position"}
                      >
                        {q.isPosLocked ? '🔓 Pos Locked' : '🔒 Lock Pos'}
                      </button>
                      <input
                        type="number"
                        placeholder="Move to #"
                        onKeyDown={(e) => handleMoveQuestion(idx, e)}
                        disabled={isBulkLocked}
                        title={isBulkLocked ? "Locked" : "Type target Q# and press Enter"}
                        style={{ width: '80px', padding: '4px 8px', borderRadius: '4px', border: '1px solid #89b4fa', background: '#11111b', color: '#cdd6f4', textAlign: 'center', outline: 'none', cursor: isBulkLocked ? 'not-allowed' : 'text' }}
                      />
                      <button className="btn-clear" disabled={isBulkLocked} style={{ padding: '4px 10px', fontSize: '12px', opacity: isBulkLocked ? 0.5 : 1, cursor: isBulkLocked ? 'not-allowed' : 'pointer' }} onClick={() => clearToBlank(q.id)} title="Replace with empty blank, preserving numbering">Clear to Blank</button>
                      <button className="btn-clear" disabled={isBulkLocked} style={{ padding: '4px 10px', fontSize: '12px', background: '#f38ba8', color: '#11111b', opacity: isBulkLocked ? 0.5 : 1, cursor: isBulkLocked ? 'not-allowed' : 'pointer' }} onClick={() => removeQuestionCompletely(q.id)} title="Delete permanently and shift UP">🗑️ Delete</button>
                    </div>
                  </div>
                  
                  <label>Question Text</label>
                  <textarea disabled={isBulkLocked} value={q.text || ""} onChange={(e) => updateQ(q.id, 'text', e.target.value)} className="q-text" />
                  
                  <label>Code Snippet</label>
                  <textarea disabled={isBulkLocked} value={q.code || ""} onChange={(e) => updateQ(q.id, 'code', e.target.value)} className="code-text" />

                  <label htmlFor={`solution-${q.id}`}>Video solution URL (optional; YouTube timestamps supported)</label>
                  <input id={`solution-${q.id}`} type="url" disabled={isBulkLocked} value={q.solutionUrl || ''} onChange={e => updateQ(q.id, 'solutionUrl', e.target.value)} placeholder="https://www.youtube.com/watch?v=...&t=90s" aria-invalid={Boolean(q.solutionUrl?.trim() && !safeSolutionUrl(q.solutionUrl))} />
                  {q.solutionUrl?.trim() && !safeSolutionUrl(q.solutionUrl) && <small style={{ color: '#f38ba8' }}>Enter a YouTube video URL with a valid timestamp.</small>}
                  <label htmlFor={`gateoverflow-${q.id}`}>GateOverflow solution URL (optional)</label>
                  <input id={`gateoverflow-${q.id}`} type="url" maxLength={2000} disabled={isBulkLocked} value={q.gateOverflowUrl || ''} onChange={e => updateQ(q.id, 'gateOverflowUrl', e.target.value)} placeholder="https://gateoverflow.in/..." aria-invalid={Boolean(q.gateOverflowUrl?.trim() && !safeGateOverflowUrl(q.gateOverflowUrl))} />
                  {q.gateOverflowUrl?.trim() && !safeGateOverflowUrl(q.gateOverflowUrl) && <small style={{ color: '#f38ba8' }}>Enter a https://gateoverflow.in/ question or answer URL.</small>}
                  <details style={{ margin: '12px 0', color: '#bac2de' }}>
                    <summary style={{ cursor: 'pointer' }}>PDF settings for this question</summary>
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                      <label>Text size<select aria-label={`PDF font for question ${qNum}`} disabled={isBulkLocked} value={q.pdfStyle?.fontSize ?? ''} onChange={e => updateQ(q.id, 'pdfStyle', { ...q.pdfStyle, fontSize: e.target.value ? Number(e.target.value) : undefined })}><option value="">Chapter default</option>{[8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32].map(size => <option key={size} value={size}>{size}pt</option>)}</select></label>
                      <label>Diagram size<select aria-label={`PDF diagram for question ${qNum}`} disabled={isBulkLocked} value={q.pdfStyle?.imageScale ?? ''} onChange={e => updateQ(q.id, 'pdfStyle', { ...q.pdfStyle, imageScale: e.target.value ? Number(e.target.value) : undefined })}><option value="">Chapter default</option>{[0.5, 0.75, 1, 1.25, 1.5].map(size => <option key={size} value={size}>{size}×</option>)}</select></label>
                      <button type="button" disabled={isBulkLocked} onClick={() => updateQ(q.id, 'pdfStyle', {})}>Reset overrides</button>
                    </div>
                  </details>
                  
                  <div className="grid-meta" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: '10px' }}>
                    <label>GATE paper<select aria-label={`Paper for question ${qNum}`} disabled={isBulkLocked} value={q.examPaper || 'CS'} onChange={e => updateQ(q.id, 'examPaper', e.target.value)}><option value="CS">CS — Computer Science</option><option value="IT">IT — Information Technology</option></select></label>
                    <label>Paper set / session<input aria-label={`Set for question ${qNum}`} disabled={isBulkLocked} value={q.setNum || ''} onChange={e => updateQ(q.id, 'setNum', e.target.value)} maxLength={16} placeholder="Blank for single paper" /></label>
                    <label>Original paper question number<input aria-label={`Original number for question ${qNum}`} type="number" min="1" max="999" disabled={isBulkLocked} value={q.paperQuestionNumber || ''} onChange={e => updateQ(q.id, 'paperQuestionNumber', e.target.value)} placeholder="From official paper, not book numbering" /></label>
                    <div><label>Year</label><select disabled={isBulkLocked} value={q.year} onChange={(e) => updateQ(q.id, 'year', e.target.value)}>{getYearOptions().map(y => <option key={y} value={y}>{y}</option>)}</select></div>
                    <div><label>Marks</label><div className="radio-group" style={{ display: 'flex', gap: '5px' }}><input disabled={isBulkLocked} type="radio" checked={q.marks === "1"} onChange={() => updateQ(q.id, 'marks', "1")} /> 1M <input disabled={isBulkLocked} type="radio" checked={q.marks === "2"} onChange={() => updateQ(q.id, 'marks', "2")} style={{ marginLeft: '10px' }} /> 2M</div></div>
                    <div><label>Images</label><div className="input-group" style={{ display: 'flex' }}><input disabled={isBulkLocked} type="text" value={q.diagram || ""} onChange={(e) => updateQ(q.id, 'diagram', e.target.value)} placeholder="e.g. 1a, 1b" style={{ borderRadius: '4px 0 0 4px' }} /><select disabled={isBulkLocked} value={q.ext} onChange={(e) => updateQ(q.id, 'ext', e.target.value)} style={{ width: '60px' }}><option value=".png">.png</option><option value=".jpg">.jpg</option></select></div></div>
                  </div>
                  
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '10px', marginBottom: '5px' }}>
                    <label style={{ color: '#f5c2e7', margin: 0 }}>Options (Paste A;B;C;D in Box A. IMG:filename for images. Blank for NAT)</label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#a6e3a1', cursor: isBulkLocked ? 'not-allowed' : 'pointer', fontSize: '13px', fontWeight: 'bold', background: '#313244', padding: '4px 10px', borderRadius: '4px' }}>
                      <input disabled={isBulkLocked} type="checkbox" checked={q.isCodeOptions || false} onChange={(e) => updateQ(q.id, 'isCodeOptions', e.target.checked)} />
                      🧑‍💻 Format Options as Code
                    </label>
                  </div>
                  
                  <div className="grid-opts" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <textarea disabled={isBulkLocked} value={q.optA || ""} onPaste={(e) => handleOptionPaste(q.id, e)} onChange={(e) => updateQ(q.id, 'optA', e.target.value)} placeholder="Option A" style={{ minHeight: '60px', padding: '8px', borderRadius: '4px', border: '1px solid #45475a', background: '#181825', color: '#cdd6f4', resize: 'vertical' }} />
                    <textarea disabled={isBulkLocked} value={q.optB || ""} onChange={(e) => updateQ(q.id, 'optB', e.target.value)} placeholder="Option B" style={{ minHeight: '60px', padding: '8px', borderRadius: '4px', border: '1px solid #45475a', background: '#181825', color: '#cdd6f4', resize: 'vertical' }} />
                    <textarea disabled={isBulkLocked} value={q.optC || ""} onChange={(e) => updateQ(q.id, 'optC', e.target.value)} placeholder="Option C" style={{ minHeight: '60px', padding: '8px', borderRadius: '4px', border: '1px solid #45475a', background: '#181825', color: '#cdd6f4', resize: 'vertical' }} />
                    <textarea disabled={isBulkLocked} value={q.optD || ""} onChange={(e) => updateQ(q.id, 'optD', e.target.value)} placeholder="Option D" style={{ minHeight: '60px', padding: '8px', borderRadius: '4px', border: '1px solid #45475a', background: '#181825', color: '#cdd6f4', resize: 'vertical' }} />
                    {q.optE && <textarea disabled={isBulkLocked} value={q.optE} onChange={e => updateQ(q.id, 'optE', e.target.value)} aria-label="Option E" style={{ minHeight: '60px' }} />}
                  </div>
                  
                  <QuestionAnswerFields question={q} disabled={isBulkLocked} onChange={updateAnswer} />
                  <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '15px', flexWrap: 'wrap' }}>
                    {hasOptions && (
                      <div style={{ display: 'flex', gap: '12px', alignItems: 'center', background: '#313244', padding: '6px 12px', borderRadius: '4px' }}>
                        <span style={{ fontSize: '12px', color: '#bac2de', fontWeight: 'bold' }}>Options Layout:</span>
                        <label style={{ fontSize: '12px', color: '#a6e3a1', cursor: isBulkLocked ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <input type="radio" disabled={isBulkLocked} checked={!q.optLayout || q.optLayout === 'auto'} onChange={() => updateQ(q.id, 'optLayout', 'auto')} /> Auto
                        </label>
                        <label style={{ fontSize: '12px', color: '#cdd6f4', cursor: isBulkLocked ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <input type="radio" disabled={isBulkLocked} checked={q.optLayout === '1col'} onChange={() => updateQ(q.id, 'optLayout', '1col')} /> 1 Column
                        </label>
                        <label style={{ fontSize: '12px', color: '#cdd6f4', cursor: isBulkLocked ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <input type="radio" disabled={isBulkLocked} checked={q.optLayout === '2col'} onChange={() => updateQ(q.id, 'optLayout', '2col')} /> 2 Columns
                        </label>
                      </div>
                    )}
                  </div>
                </div>
                
                <div id={`preview-${q.id}`} className="preview-pane" style={{ paddingLeft: '20px', width: '50%', minWidth: 0, boxSizing: 'border-box', overflowWrap: 'anywhere' }}>
                  <div style={{ color: '#a6e3a1', fontWeight: 'bold', marginBottom: '10px' }}>{previewMeta}</div>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>{previewLinks}</div>
                  {previewMain}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      
      <div className={styles.panel} id="paste_section" style={{ marginTop: 24 }}>
        <label style={{ fontSize: '16px' }}>Add questions with quick paste</label>
        <textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)} style={{ minHeight: '120px', marginTop: '10px' }}></textarea>
        <button className="btn-autofill" style={{ marginTop: '15px' }} onClick={parseAllPastedText}>⚡ Extract & Append to End</button>
      </div>
      </section>
      {syncSource && <QuestionSyncDialog source={syncSource} onClose={() => setSyncSource(null)}
        onApplied={() => loadFromMongoDB(syncSource.subject, syncSource.chapter)} />}
    </main>
  );
}
