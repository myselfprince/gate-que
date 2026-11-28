export const LATEX_CHOICE_PREAMBLE = String.raw`
\newsavebox{\GateChoiceBox}
\newsavebox{\GateChoiceProbe}
\newlength{\GateChoiceImageHeight}
\newif\ifGateChoiceGrid
\newcommand{\GateChoiceBreak}{\par\noindent}
\newcommand{\GateFitChoice}[1]{%
  \sbox{\GateChoiceBox}{#1}%
  \ifdim\wd\GateChoiceBox>\linewidth
    \resizebox{\linewidth}{!}{\usebox{\GateChoiceBox}}%
  \else\usebox{\GateChoiceBox}\fi}
\newcommand{\GateCheckChoiceWidth}[1]{%
  \setbox\GateChoiceProbe=\vbox{%
    \let\GateChoiceBreak\cr
    \halign{##\hfil\cr#1\crcr}}%
  \ifdim\wd\GateChoiceProbe>\dimexpr0.47\linewidth-2em\relax
    \GateChoiceGridfalse
  \fi}
\newcommand{\GateChoice}[2]{%
  \noindent
  \begin{minipage}[t]{2em}\vspace{0pt}\textbf{(#1)}\end{minipage}%
  \begin{minipage}[t]{\dimexpr\linewidth-2em\relax}%
    \vspace{0pt}\raggedright\noindent#2\par
  \end{minipage}\par}
\newcommand{\GateOptionImage}[1]{%
  \includegraphics[width=\linewidth,height=\GateChoiceImageHeight,keepaspectratio]{#1}}

% The stem and picture choices all use the most restrictive scale.
\ExplSyntaxOn
\fp_new:N \l_gate_image_scale_fp
\cs_new_protected:Npn \GateStartImageGroup
  { \fp_set:Nn \l_gate_image_scale_fp { inf } }
\cs_new_protected:Npn \GateLimitImageGroup #1#2#3
  {
    \hbox_set:Nn \GateChoiceProbe { \includegraphics{#1} }
    \fp_set:Nn \l_gate_image_scale_fp
      {
        min(
          \l_gate_image_scale_fp,
          \dim_to_fp:n {#2} / \dim_to_fp:n { \box_wd:N \GateChoiceProbe },
          \dim_to_fp:n {#3} / \dim_to_fp:n { \box_ht:N \GateChoiceProbe }
        )
      }
  }
\cs_new_protected:Npn \GateSharedImage #1
  { \includegraphics[scale=\fp_use:N \l_gate_image_scale_fp]{#1} }
\ExplSyntaxOff
`;

const columnWidth = { 2: '0.47\\linewidth', 3: '0.31\\linewidth', 4: '0.22\\linewidth' };
const contents = choice => '\\GateOption' + choice.letter;

function renderRows(choices, columns) {
  const rows = [];
  for (let index = 0; index < choices.length; index += columns) {
    const cells = choices.slice(index, index + columns).map(choice => {
      const cell = `\\GateChoice{${choice.letter}}{${contents(choice)}}`;
      return columns === 1 ? cell : `\\begin{minipage}[t]{${columnWidth[columns]}}\\vspace{0pt}${cell}\\end{minipage}`;
    });
    rows.push('\\noindent ' + cells.join('\\hfill%\n') + '\\par');
  }
  return rows.join('\\smallskip\n');
}

export function renderChoiceLayout(choices, layout, { shared, stemFigures, imageFile, maxImageHeight }) {
  const automatic = choices.length === 4 && (!layout || layout === 'auto');
  const columns = layout === '4col' && choices.length <= 4 ? 4 : layout === '3col' ? 3 : layout === '2col' ? 2 : 1;
  const rowLayout = count => count === 3 && choices.length > 3
    ? renderRows(choices.slice(0, 3), 3) + '\\smallskip\n' + renderRows(choices.slice(3), 1)
    : renderRows(choices, count);

  const chooseImageScale = count => {
    if (!shared) return '';
    const width = columnWidth[count] || '\\linewidth';
    const limit = (name, maxWidth) => `\\GateLimitImageGroup{${imageFile(name)}}{${maxWidth}}{\\GateChoiceImageHeight}`;
    return [
      '\\GateStartImageGroup',
      ...stemFigures.map(name => limit(name, '0.8\\linewidth')),
      ...choices.flatMap((choice, index) => choice.image
        ? [limit(choice.image, '\\dimexpr' + (count === 3 && index >= 3 ? '\\linewidth' : width) + '-2em\\relax')]
        : []),
      '\\let\\GateOptionImage\\GateSharedImage',
    ].join('\n') + '\n';
  };
  const height = maxImageHeight || '0.36\\textheight';
  const setup = [
    `\\setlength{\\GateChoiceImageHeight}{\\dimexpr ${height}*2/3\\relax}`,
    ...choices.map(choice => `\\long\\def${contents(choice)}{${choice.tex}}`),
  ];
  if (automatic) {
    setup.push('\\GateChoiceGridtrue', ...choices.map(choice => `\\GateCheckChoiceWidth{${contents(choice)}}`));
    if (shared) setup.push('\\ifGateChoiceGrid', chooseImageScale(2), '\\else', chooseImageScale(1), '\\fi');
  } else if (shared) setup.push(chooseImageScale(columns));
  const rows = automatic ? `\\ifGateChoiceGrid
${rowLayout(2)}
\\else
${rowLayout(1)}
\\fi` : rowLayout(columns);
  return { setup: setup.join('\n') + '\n', body: '\\par\\smallskip\n' + rows + '\n' };
}
