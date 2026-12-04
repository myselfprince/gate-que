import { escapeLatex, latexText, LATEX_UNICODE_PREAMBLE } from './latex-source.mjs';
import { normalizePdfSettings } from './pdf-settings.mjs';
import { documentTitle, latexLink } from './pdf-decorations.mjs';
import { storedAnswerText } from './question-answers.mjs';
import { normalizeGateOverflowUrl } from './solution-links.mjs';
import { questionExamLabel, questionPaperNumberLabel } from './paper-reference.mjs';
import { pdfFontPreamble } from './pdf-fonts.mjs';

export function buildAnswerKey({ subject, chapter, questions, pdfSettings }) {
  const settings = normalizePdfSettings(pdfSettings);
  const foreground = settings.theme === 'dark' ? 'white' : 'black';
  const paper = subject === 'yearwise';
  const title = paper ? documentTitle(subject, chapter, settings) : subject + ' - ' + chapter;
  const entries = questions.flatMap((question, index) => {
    if (question.isBlank) return [];
    const label = question.printedLabel || ('Q' + (index + 1));
    const written = (paper || question.topicImages) && question.questionType === 'SUBJECTIVE';
    const answer = storedAnswerText(question) || (written ? question.answer : '');
    const worked = written && question.referenceAnswer;
    const reference = paper && (!answer || written) ? normalizeGateOverflowUrl(question.gateOverflowUrl) : '';
    const display = [answer && latexText(answer), worked && latexText(worked, { fitTables: true }),
      reference && latexLink(reference, 'Review the GATE Overflow solution')].filter(Boolean).join('\\par\\smallskip ')
      || '\\textit{Answer not available}';
    const note = question.specialNote ? '\\par\\smallskip\\textbf{' + (paper ? 'Source note' : 'Admin special note') + ':} ' + latexText(question.specialNote) : '';
    const heading = '\\textbf{' + escapeLatex(label) + '}';
    const item = paper ? '\\item[] ' + heading + '\\enspace' : '\\item[' + heading + ']';
    const paperLabel = questionPaperNumberLabel(question);
    const source = paperLabel ? `\\par {\\footnotesize ${escapeLatex(`${questionExamLabel(question)} | ${paperLabel}`)}}` : '';
    return [`\\typeout{GATEANSWER:${index + 1}}\n${item} ${display}${source}${note}\n`];
  }).join('');
  return `\\documentclass[12pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{lmodern,amsmath,amssymb,xcolor}
\\usepackage[margin=20mm]{geometry}
\\usepackage[hidelinks]{hyperref}
${pdfFontPreamble(settings.fontFamily)}
${LATEX_UNICODE_PREAMBLE}
\\pagecolor{${settings.theme === 'dark' ? 'black' : 'white'}}
\\color{${foreground}}
\\setlength{\\emergencystretch}{3em}
\\begin{document}
\\section*{Answer key}
{\\large\\textbf{${escapeLatex(title)}}\\par}
\\medskip
Only available stored answers are included. Missing answers are marked explicitly.
\\begin{enumerate}
\\setlength{\\itemsep}{8pt}
${entries || '\\item No non-blank questions selected.'}
\\end{enumerate}
\\vfill
${settings.showWebsite && settings.websiteUrl ? latexLink(settings.websiteUrl, escapeLatex(settings.websiteLabel || settings.websiteUrl)) : ''}
\\end{document}
`;
}
