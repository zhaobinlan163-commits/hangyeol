import { strToU8, zipSync } from 'fflate';
import type { OfficialTopikWord, VocabCard } from '../types/learning';
import type { lessons } from '../data/grammarLibrary';
import type { analyzePractice } from './practiceReview';
import { printablePaper, topics, type Paper } from './practice';

type Entry = { heading: string; lines: string[] };
const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ');

export function vocabularyEntries(words: (OfficialTopikWord | VocabCard)[]): Entry[] {
  return words.map(w => ({
    heading: join(w.korean,w.spokenPronunciation,w.meaningZh),
    lines: [
      join(w.pos,'level' in w ? w.level : w.topikLevel),
      'collocation' in w ? join(w.collocation,w.collocationZh) : join(w.exampleKr,w.exampleZh),
      w.memriseTip,
    ].filter(Boolean),
  }));
}

export function grammarEntries(items: typeof lessons): Entry[] {
  return items.map(g => ({
    heading: join(g.pattern,g.titleZh,g.grade+'级'),
    lines: [g.summary,
      ...g.conjugationRules.map(r => join(r.condition,r.formula,r.example)),
      ...g.examples.map(e => join(e.korean,e.chinese)),
      '辨析　'+g.comparison,'易错　'+g.commonMistake],
  }));
}

export function paperEntries(paper: Paper, answers: boolean): Entry[] {
  const {questions,key} = printablePaper(paper);
  if (answers) {
    if (paper.finishedAt === undefined) throw Error('请先完成试卷');
    return key.map((item,i) => {
      const index = questions[i].options.indexOf(item.answer);
      return {heading:(index < 0 ? '' : 'ABCD'[index] + '. ') + item.answer, lines:[item.explanation]};
    });
  }
  return questions.map(q => ({
    heading:join(topics[q.kind],q.prompt),
    lines:[q.clue,...(q.options.length ? q.options.map((o,i) => 'ABCD'[i]+'. '+o) : ['作答　________________________'])],
  }));
}

export function mistakeEntries(points: ReturnType<typeof analyzePractice>): Entry[] {
  return points.map(({question:q,wrong,total,mastered,lastError}) => ({
    heading:join(topics[q.kind],q.prompt),
    lines:[join(q.grade?q.grade+'级':'视频',mastered?'已掌握':'待巩固','答错 '+wrong+' / '+total+' 次'),
      q.clue,...q.options.map((o,i) => 'ABCD'[i]+'. '+o),
      '最近错答　'+lastError?.response,'正确答案　'+q.answer,q.explanation],
  }));
}

function escapeXml(value: string) {
  return value.replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
}

function paragraph(value: string, size = 22, keep = false) {
  const content = escapeXml(value).split(/\r?\n/).map(line => '<w:t xml:space="preserve">'+line+'</w:t>').join('<w:br/>');
  return `<w:p><w:pPr>${keep ? '<w:keepNext/>' : ''}<w:keepLines/>
    <w:spacing w:before="${size>22?200:0}" w:after="90"/></w:pPr>
    <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Microsoft YaHei"/>
    ${size>22?'<w:b/>':''}<w:color w:val="${size>22?'164983':'253547'}"/>
    <w:sz w:val="${size}"/></w:rPr>${content}</w:r></w:p>`;
}

export function makeWord(title: string, entries: Entry[]) {
  if (!entries.length) throw Error('暂无内容');
  const body = entries.map(({heading,lines},i) => {
    const rows = lines.filter(Boolean);
    return paragraph((i+1)+'. '+heading,26,true) +
      rows.map((line,j) => paragraph(line,22,j < rows.length-1)).join('');
  }).join('');
  const ns = 'http://schemas.openxmlformats.org/';
  return zipSync({
    '[Content_Types].xml':strToU8(`<Types xmlns="${ns}package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels':strToU8(`<Relationships xmlns="${ns}package/2006/relationships">
      <Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml':strToU8(`<w:document xmlns:w="${ns}wordprocessingml/2006/main"><w:body>
      ${paragraph(title,36,true)}${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="480" w:footer="480" w:gutter="0"/>
      </w:sectPr></w:body></w:document>`),
  });
}
