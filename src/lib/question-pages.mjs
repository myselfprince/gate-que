import { collectLatexImages, escapeLatex, renderSourceQuestion, LISTINGS_UNICODE, LATEX_UNICODE_PREAMBLE } from './latex-source.mjs';
import { LATEX_CHOICE_PREAMBLE } from './latex-choice-layout.mjs';
import { normalizePdfSettings, PDF_PAGE_SIZES, questionPdfSettings } from './pdf-settings.mjs';
import { documentTitle, pageDecorations, watermarkTex, YOUTUBE_ICON_TEX } from './pdf-decorations.mjs';
import { answerTogglePreamble, ANSWER_TOGGLE_CATALOG } from './pdf-answers.mjs';
import { questionHeaderLabel } from './paper-reference.mjs';
import { pdfFontPreamble } from './pdf-fonts.mjs';

// PDF and editable-source exports measure the whole question before trying a
// continuation. Keep the stem and choices editable and typeset at full width.
export function buildQuestionPages({ subject, chapter, questions, pdfSettings }, {
  startIndex = 0, pageOffset = 0, totalQuestions = questions.length, imageRoot = 'images', fontRoot = 'fonts',
} = {}) {
  collectLatexImages(questions);
  const settings = normalizePdfSettings(pdfSettings);
  const { widthPt, heightPt } = PDF_PAGE_SIZES[settings.pageSize];
  const foreground = settings.theme === 'dark' ? 'white' : 'black';
  const workingSpace = settings.workingLines ? `{\\color{${foreground}!35}\\vbox{\\offinterlineskip{\\fontsize{9}{12}\\selectfont Working space\\strut}\\vskip2pt\n${'\\hrule height0.3pt\\vskip13.7pt\n'.repeat(settings.workingLines)}}}\\par\n` : '';
  const title = escapeLatex(documentTitle(subject, chapter, settings));
  let source = `\\documentclass[12pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{lmodern}
\\usepackage[paperwidth=${widthPt.toFixed(3)}bp,paperheight=${heightPt.toFixed(3)}bp,margin=${settings.marginMm}mm]{geometry}
\\usepackage{amsmath,amssymb,graphicx,listings,xcolor}
\\usepackage[hidelinks]{hyperref}
${pdfFontPreamble(settings.fontFamily, fontRoot)}
${LATEX_UNICODE_PREAMBLE}
${LATEX_CHOICE_PREAMBLE}
\\pagecolor{${settings.theme === 'dark' ? 'black' : 'white'}}
\\color{${foreground}}
\\pagestyle{empty}
\\setlength{\\parindent}{0pt}
\\setlength{\\parskip}{0pt}
\\setlength{\\tabcolsep}{0pt}
\\setlength{\\emergencystretch}{3em}
\\lstset{basicstyle=\\ttfamily\\fontsize{15}{20}\\selectfont\\color{${foreground}},breaklines=true,columns=fullflexible,keepspaces=true,frame=single,rulecolor=\\color{${foreground}!35},aboveskip=12pt,belowskip=12pt,${LISTINGS_UNICODE}}
\\newsavebox{\\questionbox}
\\newsavebox{\\questionfirstbox}
\\newsavebox{\\questionnextbox}
\\newsavebox{\\questioncodebox}
\\newsavebox{\\pageheaderbox}
\\newsavebox{\\pagefooterbox}
\\newsavebox{\\pagefooterwithoutanswer}
\\newsavebox{\\gatewatermarkbox}
\\newlength{\\gatewatermarkx}
\\newlength{\\gatewatermarky}
${YOUTUBE_ICON_TEX}
${settings.answerMode === 'toggle' ? answerTogglePreamble(foreground) : ''}
\\newcommand{\\questioncodescale}{1}
\\newlength{\\questionheight}
\\newlength{\\questionimageheight}
\\newif\\ifquestionsplit
\\newcommand{\\questionbody}{}
\\newcommand{\\questionchoices}{}
\\newcommand{\\questionsetup}{}
\\newcommand{\\gateboxheight}[1]{\\dimexpr\\ht#1+\\dp#1\\relax}
\\begin{document}
`;
  questions.forEach((q, index) => {
    const style = questionPdfSettings(settings, q.pdfStyle);
    // A larger listing is scaled after capture. Reserve a narrower source box
    // so its scaled frame never grows beyond the full text width.
    const markerPosition = (q.text || '').indexOf('[CODE]');
    const codeAndDiagramColumns = !q.isBlank && q.optLayout === '4col' && q.code && markerPosition >= 0
      && !/\[(?:IMG_\d+|MATH_\d+|DIAGRAM_PLACEHOLDER)\]/.test(q.text.slice(0, markerPosition))
      && ['optA', 'optB', 'optC', 'optD'].every(key => q[key]?.startsWith('IMG:'));
    const codeWidth = codeAndDiagramColumns ? '0.43\\textwidth' : style.fontSize > 18 ? `${(1 / Number((style.fontSize / 18).toFixed(3))).toFixed(6)}\\textwidth` : '\\textwidth';
    if (index) source += '\\clearpage\n';
    const page = pageOffset + startIndex + index + 1;
    const marker = startIndex + index + 1;
    source += `\n% Question page ${page}\n\\typeout{GATEQUESTION:${marker}}\n`;
    const decorations = pageDecorations({ settings, question: q, page, total: totalQuestions, foreground });
    const firstDecorations = pageDecorations({ settings: { ...settings, answerMode: 'none' }, question: q, page, total: totalQuestions, foreground });
    const showTitle = settings.titleMode === 'every' || (settings.titleMode === 'first' && startIndex + index === 0);
    const box = (name, content, alignment = '') => content
      ? `\\begin{lrbox}{\\${name}}\\begin{minipage}${alignment}{\\textwidth}\n${content}\\par\\end{minipage}\\end{lrbox}\n`
      : `\\sbox{\\${name}}{}\n`;
    const watermark = watermarkTex(settings, foreground);
    source += box('pageheaderbox', decorations.top) + box('pagefooterbox', decorations.bottom) + box('pagefooterwithoutanswer', firstDecorations.bottom);
    source += `\\setlength{\\questionheight}{\\dimexpr\\textheight-32pt-\\ht\\pageheaderbox-\\dp\\pageheaderbox-\\ht\\pagefooterbox-\\dp\\pagefooterbox-${settings.workingLines ? (settings.workingLines + 1) * 14 : 0}pt\\relax}\n`;
    const number = String(page);
    const meta = questionHeaderLabel(q);
    const titleAlignment = { left: 'raggedright', center: 'centering', right: 'raggedleft' }[settings.titleAlignment];
    const titleTex = showTitle ? `{\\${titleAlignment}\\fontsize{${settings.titleFontSize}}{${settings.titleFontSize + 4}}\\selectfont\\color{${foreground}!65} ${title}\\par}
\\vspace{8pt}
{\\color{${foreground}!30}\\hrule height 0.4pt}
\\vspace{18pt}
` : '';
    const heading = (continued = false) => {
      const label = settings.showQuestionNumber ? escapeLatex(q.printedLabel || number) : '';
      const suffix = continued ? (label ? '(continued)' : 'Question continued') : '';
      const fields = [label, settings.showQuestionMeta ? escapeLatex(meta) : '', suffix].filter(Boolean);
      return fields.length ? `{\\fontsize{15}{21}\\selectfont\\bfseries ${fields.join('\\quad ')}\\par}\n\\vspace{12pt}\n` : '';
    };
    // Capture verbatim code once outside conditionals. The measured question
    // can then reflow at full width, independently scaling the saved listing.
    const codeReference = '\n\\par\\medskip\\noindent\\scalebox{\\questioncodescale}{\\usebox{\\questioncodebox}}\\par\\medskip\n';
    const renderOptions = { imageRoot, maxImageHeight: '\\questionimageheight', codeRenderer: () => codeReference, separateChoices: true };
    const [intro, ...tail] = codeAndDiagramColumns ? (q.text || '').split('[CODE]') : [];
    const rendered = codeAndDiagramColumns
      ? renderSourceQuestion({ ...q, text: tail.join('[CODE]'), code: '', optLayout: '2col' }, renderOptions)
      : renderSourceQuestion(q, renderOptions);
    const { setup, choices } = rendered;
    let { stem } = rendered;
    let whole = '\\questionsetup\\questionbody\\questionchoices';
    let splitStem = '\\questionsetup\\questionbody';
    if (codeAndDiagramColumns) {
      source += `\\def\\questionintro{${renderSourceQuestion({ text: intro })}}\\def\\gatequestioncode{${codeReference}}\n`;
      whole = String.raw`\questionintro\par\medskip\noindent
\begin{minipage}[t]{0.43\textwidth}\vspace{0pt}\gatequestioncode\end{minipage}\hfill
\begin{minipage}[t]{0.53\textwidth}\vspace{0pt}\questionsetup\questionbody\questionchoices\end{minipage}\par`;
      splitStem = '\\questionsetup\\questionintro\\gatequestioncode\\questionbody';
    }
    if (!q.isBlank && !q.isProof && !choices && !/_{3,}/.test(q.text || '')) stem += '\n\\par\\medskip\\textbf{Answer:} \\rule{3cm}{0.4pt}\n';
    const fitSize = fontSize => `
\\def\\questionfontsize{${fontSize}}
\\setlength{\\questionimageheight}{${(0.36 * fontSize / 18 * style.imageScale).toFixed(3)}\\textheight}
\\renewcommand{\\questioncodescale}{${(fontSize / 18).toFixed(3)}}
\\def\\questionfont{\\fontsize{${fontSize}}{${(fontSize * style.lineSpacing).toFixed(2)}}\\selectfont}
`;
    const primary = titleTex + heading();
    const measure = fontSize => fitSize(fontSize) + box('questionbox', primary + '\\questionfont\n' + whole, '[t]');
    if (q.code && !q.isBlank) source += `\\begin{lrbox}{\\questioncodebox}
\\begin{minipage}{${codeWidth}}
${renderSourceQuestion({ text: '[CODE]', code: q.code })}
\\end{minipage}
\\end{lrbox}
`;
    source += `\\renewcommand{\\questionbody}{%\n${stem}\n}
\\renewcommand{\\questionsetup}{%\n${setup}\n}
\\renewcommand{\\questionchoices}{%\n${choices}\n}
\\questionsplitfalse
`;
    const readable = Math.max(style.minFontSize, Math.min(12, style.fontSize));
    source += measure(style.fontSize);
    for (let fontSize = style.fontSize - 1; fontSize >= readable; fontSize--) {
      source += `\\ifdim\\dimexpr\\ht\\questionbox+\\dp\\questionbox\\relax>\\questionheight\n${measure(fontSize)}\\fi\n`;
    }
    source += '\\ifdim\\gateboxheight{\\questionbox}>\\questionheight\n';
    const continuation = heading(true);
    // Prefer moving the complete choice group. Otherwise allow TeX to break
    // the body between paragraphs or choice rows.
    if (choices) {
      for (let fontSize = style.fontSize; fontSize >= readable; fontSize--) {
        source += `\\ifquestionsplit\\else
${fitSize(fontSize)}
${box('questionfirstbox', primary + '\\questionfont\n' + splitStem)}
${box('questionnextbox', continuation + '\\questionfont\n\\questionsetup\\questionchoices')}
\\ifdim\\gateboxheight{\\questionfirstbox}>\\questionheight\\else
\\ifdim\\gateboxheight{\\questionnextbox}>\\questionheight\\else\\questionsplittrue\\fi\\fi
\\fi
`;
      }
    }
    for (let fontSize = style.fontSize; fontSize >= readable; fontSize--) {
      source += `\\ifquestionsplit\\else
${fitSize(fontSize)}
\\setbox\\questionnextbox=\\vbox{\\hsize=\\textwidth
${primary}\\questionfont
${splitStem}\\questionchoices\\par}
\\ifdim\\gateboxheight{\\questionnextbox}>\\questionheight
\\setbox\\questionfirstbox=\\vsplit\\questionnextbox to \\questionheight
\\setbox\\questionfirstbox=\\vbox{\\unvbox\\questionfirstbox}
\\setbox\\questionnextbox=\\vbox{\\hsize=\\textwidth
${continuation}\\unvbox\\questionnextbox}
\\ifdim\\gateboxheight{\\questionfirstbox}>\\questionheight\\else
\\ifdim\\gateboxheight{\\questionnextbox}>\\questionheight\\else\\questionsplittrue\\fi\\fi
\\fi
\\fi
`;
    }
    source += '\\ifquestionsplit\\else\n' + fitSize(readable);
    for (let fontSize = readable - 1; fontSize >= style.minFontSize; fontSize--) {
      source += `\\ifdim\\gateboxheight{\\questionbox}>\\questionheight\n${measure(fontSize)}\\fi\n`;
    }
    source += '\\fi\n\\fi\n';
    const top = decorations.top ? '\\noindent\\usebox{\\pageheaderbox}\\par\\vspace{10pt}\\nointerlineskip' : '';
    const bottom = decorations.bottom ? '\\noindent\\usebox{\\pagefooterbox}\\par' : '';
    const firstBottom = firstDecorations.bottom ? '\\noindent\\usebox{\\pagefooterwithoutanswer}\\par' : '';
    source += `
\\ifquestionsplit
\\typeout{GATEFIT:${marker}:FONT:\\questionfontsize:PAGES:2}
${watermark}
${top}
\\noindent\\usebox{\\questionfirstbox}\\par\\vfill
${firstBottom}
\\newpage
${watermark}
${top}
\\noindent\\usebox{\\questionnextbox}
\\else
\\typeout{GATEFIT:${marker}:FONT:\\questionfontsize:PAGES:1}
${watermark}
${top}
\\noindent
\\ifdim\\gateboxheight{\\questionbox}>\\questionheight
  ${style.overflow === 'warn' ? `\\typeout{GATEFITWARNING:${marker}}\\resizebox*{!}{\\questionheight}{\\usebox{\\questionbox}}` : `\\PackageError{G4Gate}{Question ${escapeLatex(q.printedLabel || number)} does not fit at minimum font ${style.minFontSize}pt}{Reduce the font or diagram size in PDF settings.}`}
\\else
  \\usebox{\\questionbox}
\\fi
\\fi
\\par\\vfill
${workingSpace}
${bottom}
`;
  });
  return source + (settings.answerMode === 'toggle' ? ANSWER_TOGGLE_CATALOG + '\n' : '') + '\\end{document}\n';
}
