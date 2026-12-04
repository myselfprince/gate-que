'use client';
/* eslint-disable @next/next/no-img-element -- Runtime PYQ diagram paths. */
import { useEffect, useRef, useState } from 'react';
import styles from './mock.module.css';
import { questionDiagramUrl } from '@/lib/year-paper-assets.mjs';

export function loadMath() {
  if (window.MathJax?.typesetPromise) return Promise.resolve(window.MathJax.startup?.promise).then(() => window.MathJax);
  if (!window.gateMockMathPromise) window.gateMockMathPromise = new Promise((resolve, reject) => {
    window.MathJax = { tex: { inlineMath: [['$', '$'], ['\\(', '\\)']], displayMath: [['$$', '$$'], ['\\[', '\\]']] }, startup: { typeset: false } };
    const script = document.createElement('script'); script.src = '/vendor/mathjax/tex-mml-chtml.js'; script.async = true;
    script.onload = () => window.MathJax.startup.promise.then(() => resolve(window.MathJax), reject);
    script.onerror = () => { window.gateMockMathPromise = null; reject(new Error('Math rendering unavailable.')); };
    document.head.appendChild(script);
  });
  return window.gateMockMathPromise;
}

export function MockOption({ question, text }) {
  if (/^IMG:/i.test(text)) return <Diagram question={question} name={text.slice(4).trim()} />;
  if (/\[MATH_\d+\]/.test(text)) return <span className={styles.prose}>{text.split(/(\[MATH_\d+\])/g).map((part, index) => {
    const match = part.match(/^\[MATH_(\d+)\]$/);
    return match ? <Diagram key={index} question={question} name={imageNames(question)[Number(match[1]) - 1]} inline /> : part;
  })}</span>;
  return question.isCodeOptions ? <code className={styles.prose}>{text}</code> : <span className={styles.prose}>{text}</span>;
}
const imageNames = question => (question.diagram || '').split(',').map(name => name.trim()).filter(Boolean);
function Diagram({ question, name, inline = false }) {
  const [failed, setFailed] = useState(false);
  const urls = question.previewImageUrls;
  const src = urls && Object.hasOwn(urls, name) ? urls[name] : questionDiagramUrl(question, name);
  if (!src || failed) return <span role="alert">[Diagram unavailable — report this question]</span>;
  return <img className={inline ? styles.inlineMathImage : styles.diagram} src={src} loading={question.lazyImages ? 'lazy' : undefined}
    alt={inline ? 'Mathematical expression' : 'Question diagram ' + name} onError={() => setFailed(true)} />;
}
const pendingMath = new Map();
let mathObserver;

export function observeMath(node, typeset) {
  mathObserver ||= new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const ready = pendingMath.get(entry.target);
      pendingMath.delete(entry.target);
      mathObserver.unobserve(entry.target);
      ready?.();
    }
  }, { rootMargin: '420px' });
  pendingMath.set(node, typeset);
  mathObserver.observe(node);
  return () => { pendingMath.delete(node); mathObserver.unobserve(node); };
}

export default function MockQuestion({ question, children, lazyMath = false }) {
  const ref = useRef(null);
  const [mathError, setMathError] = useState('');
  useEffect(() => {
    let disposed = false;
    const node = ref.current;
    let requested = false;
    const typeset = () => {
      requested = true;
      loadMath().then(async math => { if (!disposed && node) { await math.typesetPromise([node]); if (!disposed) node.dataset.mathReady = 'true'; } }).catch(() => { if (!disposed) setMathError('Math renderer could not load; formula source is shown.'); });
    };
    let disconnect;
    if (lazyMath && node && typeof IntersectionObserver !== 'undefined') disconnect = observeMath(node, typeset);
    else typeset();
    return () => { disposed = true; disconnect?.(); if (requested && node && window.MathJax?.typesetClear) window.MathJax.typesetClear([node]); };
  }, [question.key, lazyMath]);
  const names = imageNames(question);
  const used = new Set(['A', 'B', 'C', 'D', 'E'].flatMap(letter =>
    Array.from((question['opt' + letter] || '').matchAll(/\[MATH_(\d+)\]/g), match => Number(match[1]) - 1)));
  const pieces = question.text.split(/(\[CODE\]|\[(?:IMG|MATH)_\d+\]|\[DIAGRAM_PLACEHOLDER\])/g);
  return <div ref={ref} className={styles.questionContent}>
    <div className={styles.prose}>{pieces.map((piece, index) => {
      if (piece === '[CODE]') return <pre key={index}>{question.code || '[Code unavailable]'}</pre>;
      if (/^\[(?:(?:IMG|MATH)_\d+|DIAGRAM_PLACEHOLDER)\]$/.test(piece)) {
        const number = piece === '[DIAGRAM_PLACEHOLDER]' ? 0 : Number(piece.match(/\d+/)[0]) - 1;
        used.add(number); return <Diagram key={index} question={question} name={names[number]} inline={piece.startsWith('[MATH_')} />;
      }
      return <span key={index}>{piece}</span>;
    })}</div>
    {question.code && !question.text.includes('[CODE]') && <pre>{question.code}</pre>}
    {names.map((name, index) => !used.has(index) && <Diagram key={`${index}-${name}`} question={question} name={name} />)}
    {children}
    {mathError && <small role="status">{mathError}</small>}
  </div>;
}
