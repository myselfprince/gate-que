import { createHash } from 'node:crypto';
import { latexSegments } from './latex-segments.mjs';
import { LATEX_CHOICE_PREAMBLE, renderChoiceLayout } from './latex-choice-layout.mjs';
import { questionExamLabel, questionPaperNumberLabel } from './paper-reference.mjs';
import { TOPIC_UPLOAD_PATTERN } from './topic-question-edit.mjs';
import { questionAssetLocation } from './year-paper-assets.mjs';

const escapes = {
  '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '#': '\\#', '$': '\\$',
  '%': '\\%', '&': '\\&', '_': '\\_', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
  '•': '\\textbullet{}', '’': "'", '‘': "'", '“': '"', '”': '"', '–': '--', '—': '---',
};

export const escapeLatex = (text = '') => String(text).replace(/[\\{}#$%&_~^•’‘“”–—]/g, (c) => escapes[c]);

// A literal percent starts a TeX comment even inside $...$ or \text{...}.
// Preserve existing \% escapes; an even backslash run ends in a line break.
const normalizeMathForTex = (text) => text.replace(/(\\*)([%#])/g, (match, slashes, symbol) =>
  slashes.length % 2 ? match : `${slashes}\\${symbol}`)
  .replace(/\\(lt|gt)\b/g, (_, command) => command === 'lt' ? '<' : '>');

const escapeProse = (text) => text.split(/(\\[%#$&_{}])/g)
  .map(part => /^\\[%#$&_{}]$/.test(part) ? part : escapeLatex(part)).join('');

const renderMath = (part, fitTables, choice) => {
  const normalized = normalizeMathForTex(part);
  if (!choice && (!fitTables || !/\\begin\{(?:array|aligned|matrix|[bpvBV]matrix|cases)\}/.test(normalized))) return normalized;
  const display = normalized.startsWith('$$') || normalized.startsWith('\\[');
  const delimiterLength = normalized.startsWith('$') ? (display ? 2 : 1) : 2;
  const body = normalized.slice(delimiterLength, -delimiterLength);
  if (choice) return `\\GateFitChoice{${display ? '$\\displaystyle ' + body + '$' : normalized}}`;
  // Wide tables must fit horizontally as well as vertically. Keep their LaTeX
  // editable and scale only a math block that exceeds the available line width.
  const fitted = `\\begingroup\\setbox0=\\hbox{$${display ? '\\displaystyle ' : ''}${body}$}\\ifdim\\wd0>\\linewidth\\resizebox{\\linewidth}{!}{\\copy0}\\else\\copy0\\fi\\endgroup`;
  return `\\par\\smallskip\\noindent\\makebox[\\linewidth][c]{${fitted}}\\par\\smallskip `;
};

export const latexText = (text = '', { fitTables = false, choice = false } = {}) => latexSegments(text)
  .map(({ math, text: part }) => math ? renderMath(part, fitTables, choice) : part.split(/(_{3,})/).map((run) => /^_{3,}$/.test(run)
    ? '\\rule{2cm}{0.4pt}' : escapeProse(run).replace(/\r?\n/g, choice ? '\\GateChoiceBreak\n' : '\\par\n')).join(''))
  .join('');

export const LISTINGS_UNICODE = String.raw`literate={≥}{{$\geq$}}1 {≤}{{$\leq$}}1 {≠}{{$\neq$}}1 {←}{{$\leftarrow$}}1 {→}{{$\rightarrow$}}1 {²}{{$^2$}}1 {×}{{$\times$}}1 {ε}{{$\varepsilon$}}1`;

// Printed papers mix TeX formulas with literal mathematical characters.
const unicodeMath = {
  '−': '-', '×': '\\times', '→': '\\to', '←': '\\leftarrow', '∅': '\\varnothing',
  'ε': '\\varepsilon', 'ϵ': '\\epsilon', '⊆': '\\subseteq', '⊂': '\\subset',
  'Θ': '\\Theta', 'Δ': '\\Delta', 'Ω': '\\Omega', 'Σ': '\\Sigma', '≤': '\\leq',
  '≥': '\\geq', '′': '\\prime', '≠': '\\ne', '²': '{}^2', 'ᵀ': '{}^\\mathsf{T}',
  '⟹': '\\Longrightarrow', '⇔': '\\Leftrightarrow', '∧': '\\land', '∨': '\\lor',
  '¬': '\\lnot', '◻': '\\square', '∩': '\\cap', '∞': '\\infty', '≡': '\\equiv',
  '∈': '\\in', '∉': '\\notin', '⊥': '\\bot', '≈': '\\approx', '∥': '\\parallel',
  '⌊': '\\lfloor', '⌋': '\\rfloor', '·': '\\cdot', '°': '{}^\\circ',
};
const unicodeText = { '₹': 'Rs.', '…': '\\ldots{}', '①': '\\textcircled{1}', '②': '\\textcircled{2}', '③': '\\textcircled{3}', '④': '\\textcircled{4}' };
export const LATEX_UNICODE_PREAMBLE = Object.entries({
  ...Object.fromEntries(Object.entries(unicodeMath).map(([char, tex]) => [char, '\\ensuremath{' + tex + '}'])),
  ...unicodeText,
}).map(([char, tex]) => '\\DeclareUnicodeCharacter{' + char.codePointAt(0).toString(16).toUpperCase() + '}{' + tex + '}').join('\n');

const safeImage = (name) => /^[A-Za-z0-9 .()_-]+$/.test(name) && name !== '.' && name !== '..';
const imageNames = (question) => (question.diagram || '').split(',').map((name) => name.trim()).filter(Boolean);
const optionLetters = ['A', 'B', 'C', 'D', 'E'];
const imageChoice = option => /^IMG:/i.test(option || '') ? option.slice(4).trim() : null;

function questionImageFile(question, name) {
  if ((question.topicImages || question.syncedAssetSource) && TOPIC_UPLOAD_PATTERN.test(name)) return name + '.png';
  const extension = question.ext || '.png';
  if (!question.assetChapter && !question.syncedAssetSource) return name + extension;
  const { subject, chapter } = questionAssetLocation(question);
  const location = subject ? `${subject}/${chapter}` : chapter;
  const chapterKey = createHash('sha256').update(location).digest('hex').slice(0, 16);
  return `${chapterKey}-${extension.slice(1)}-${name}${/\.(png|jpe?g)$/i.test(extension) ? extension : '.png'}`;
}

export function collectLatexImageEntries(questions) {
  const files = new Map();
  for (const q of questions) {
    const { subject, chapter } = questionAssetLocation(q);
    const names = [...imageNames(q), ...optionLetters.map(letter => imageChoice(q['opt' + letter])).filter(name => name !== null)];
    for (const name of names) {
      if (!safeImage(name)) throw new Error('An image reference is invalid.');
      const source = name + (q.ext || '.png');
      if (!/\.(png|jpe?g|gif|webp)$/i.test(source)) throw new Error('An image extension is invalid.');
      const file = questionImageFile(q, name);
      const uploadId = (q.topicImages || q.syncedAssetSource) && name.match(TOPIC_UPLOAD_PATTERN)?.[1];
      files.set(file, { file, source, chapter, ...(subject && { subject }), ...(uploadId && { uploadId }) });
    }
  }
  return [...files.values()];
}

export const collectLatexImages = questions => collectLatexImageEntries(questions).map(asset => asset.file);

export function renderSourceQuestion(q, { imageRoot = 'images', maxImageHeight, codeRenderer, separateChoices = false } = {}) {
  const result = (setup, stem, choices = '') => separateChoices ? { setup, stem, choices } : setup + stem + choices;
  if (q.isBlank) return result('', '\\textit{Blank placeholder.}');
  const names = imageNames(q);
  const used = new Set();
  const choices = optionLetters.flatMap(letter => {
    const text = q['opt' + letter];
    return text ? [{ letter, text, image: imageChoice(text) }] : [];
  });
  const shared = choices.filter(choice => choice.image).length > 1;
  const stemFigures = new Set();
  const imageFile = name => `\\detokenize{${imageRoot}/${questionImageFile(q, name)}}`;
  const image = name => {
    stemFigures.add(name);
    const file = imageFile(name);
    const figure = shared ? `\\GateSharedImage{${file}}`
      : `\\includegraphics[width=0.8\\linewidth,${maxImageHeight ? `height=${maxImageHeight},` : ''}keepaspectratio]{${file}}`;
    return `\n\\begin{center}${figure}\\end{center}\n`;
  };
  const code = q.code ? (codeRenderer ? codeRenderer(q.code)
    : `\n\\begin{lstlisting}\n${q.code.replace(/\\end\{lstlisting\}/g, '[end listing]')}\n\\end{lstlisting}\n`) : '';
  let codeUsed = false;
  const inline = (index) => {
    if (!names[index]) throw new Error('A mathematical expression has no image reference.');
    used.add(index);
    return `\\raisebox{-0.4ex}{\\includegraphics[width=\\linewidth,height=2.35ex,keepaspectratio]{${imageFile(names[index])}}}`;
  };
  const fragments = (text, choice = false) => text.split(/(\[MATH_\d+\])/g).map(part => {
    const match = part.match(/^\[MATH_(\d+)\]$/);
    return match ? inline(Number(match[1]) - 1) : latexText(part, { fitTables: true, choice });
  }).join('');
  let body = (q.text || '').split(/(\[IMG_\d+\]|\[DIAGRAM_PLACEHOLDER\]|\[CODE\])/g).map((part) => {
    if (part === '[CODE]') { codeUsed = true; return code; }
    const match = part.match(/^\[IMG_(\d+)\]$/);
    const index = match ? Number(match[1]) - 1 : part === '[DIAGRAM_PLACEHOLDER]' ? 0 : -1;
    if (index >= 0) {
      if (!names[index]) throw new Error('A question image placeholder has no image reference.');
      used.add(index);
      return image(names[index]);
    }
    return fragments(part);
  }).join('');
  const formatted = choices.map(({ letter, text, image }) => {
    const tex = image ? `\\GateOptionImage{${imageFile(image)}}` : q.isCodeOptions
      ? text.split(/\r?\n/).map(line => `\\GateFitChoice{\\texttt{${escapeLatex(line).replaceAll(' ', '\\ ')}}}`).join('\\GateChoiceBreak\n')
      : fragments(text, true);
    return { letter, image, tex };
  });
  names.forEach((name, i) => { if (!used.has(i)) body += image(name); });
  if (!codeUsed) body += code;
  if (!formatted.length) return result('', body);
  const layout = renderChoiceLayout(formatted, q.optLayout, { shared, stemFigures: [...stemFigures], imageFile, maxImageHeight });
  return result(layout.setup, body, layout.body);
}

export function buildLatexSource({ subject, chapter, questions }) {
  collectLatexImages(questions);
  let source = `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[margin=20mm]{geometry}
\\usepackage{amsmath,amssymb,graphicx,listings}
${LATEX_UNICODE_PREAMBLE}
${LATEX_CHOICE_PREAMBLE}
\\lstset{basicstyle=\\ttfamily\\small,breaklines=true,columns=fullflexible,keepspaces=true,${LISTINGS_UNICODE}}
\\setlength{\\parindent}{0pt}
\\sloppy
\\begin{document}
\\section*{${escapeLatex(subject)} --- ${escapeLatex(chapter)}}
\\begin{enumerate}
`;
  for (const q of questions) {
    const number = q.source?.questionNumber;
    const meta = [questionExamLabel(q), `${q.marks} Mark`, q.questionType, questionPaperNumberLabel(q)].filter(Boolean).join(' | ');
    source += `\n\\item${number ? `[\\textbf{${escapeLatex(number)}}]` : ''} \\begin{minipage}[t]{\\linewidth}\n\\textbf{[${escapeLatex(meta)}]}\\par\\smallskip\n`;
    source += `${renderSourceQuestion(q)}\n\\end{minipage}\n\\par\\bigskip\n`;
  }
  source += '\\end{enumerate}\n';
  const answered = questions.filter((q) => q.correctOptions?.length || q.natAnswer);
  if (answered.length) {
    source += '\\clearpage\\section*{Answer key}\n\\renewcommand{\\arraystretch}{1.5}\n\\begin{tabular}{@{}ll@{\\qquad}ll@{\\qquad}ll@{}}\n';
    const cells = answered.map((q) => {
      const number = q.source?.questionNumber || String(questions.indexOf(q) + 1);
      const answer = q.correctOptions?.length ? q.correctOptions.join(', ') : q.natAnswer;
      return `\\textbf{${escapeLatex(number)}} & ${latexText(answer)}`;
    });
    for (let i = 0; i < cells.length; i += 3) {
      const row = cells.slice(i, i + 3);
      while (row.length < 3) row.push(' & ');
      source += `${row.join(' & ')} \\\\\n`;
    }
    source += '\\end{tabular}\n';
  }
  return source + '\\end{document}\n';
}
