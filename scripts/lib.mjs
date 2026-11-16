/** Helpers shared by the sync script, the issue actions and the tests. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const MATERIAL_CATS = ['exam', 'colloquium', 'lecture', 'lab', 'other'];
const MAX_ATTACHMENTS = 20;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const ATTACHMENT_URL = /^https:\/\/github\.com\/user-attachments\/(?:files|assets)\/[\w./%-]+$/;
const COURSE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const CONTENT_TYPE_EXT = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'text/plain': 'txt' };

/** Allowed uploads and the leading bytes each must have, so a renamed program is rejected. */
const startsWith = (...signature) => (b) => signature.every((value, i) => b[i] === value);
const notBinary = (b) => !b.subarray(0, 8192).includes(0);
const OOXML = startsWith(0x50, 0x4b, 0x03, 0x04);
const OLE = startsWith(0xd0, 0xcf, 0x11, 0xe0);
const JPEG = startsWith(0xff, 0xd8, 0xff);
const MATERIAL_TYPES = {
  pdf: startsWith(0x25, 0x50, 0x44, 0x46),
  docx: OOXML, pptx: OOXML, odt: OOXML,
  doc: OLE, ppt: OLE,
  rtf: startsWith(0x7b, 0x5c, 0x72, 0x74, 0x66),
  txt: notBinary, md: notBinary,
  png: startsWith(0x89, 0x50, 0x4e, 0x47),
  jpg: JPEG, jpeg: JPEG,
};

/** Reads course, category and GitHub attachment links from a "share materials" issue. */
export function parseMaterialIssue(body) {
  const text = body ?? '';
  const courseId = /^course:\s*(\S+)\s*$/m.exec(text)?.[1];
  const category = /^category:\s*(\S+)\s*$/m.exec(text)?.[1];
  if (!COURSE_ID.test(courseId ?? '')) throw new Error('Invalid course.');
  if (!MATERIAL_CATS.includes(category)) throw new Error('Invalid category.');

  const found = new Map();
  const add = (name, url) => {
    if (ATTACHMENT_URL.test(url) && !found.has(url)) found.set(url, name || url.split('/').pop());
  };
  for (const m of text.matchAll(/!?\[([^\]]*)\]\((https:[^\s)]+)\)/g)) add(m[1], m[2]);
  for (const m of text.matchAll(/<img\b[^>]*>/gi)) {
    const src = /\bsrc="([^"]+)"/.exec(m[0])?.[1];
    if (src) add(/\balt="([^"]*)"/.exec(m[0])?.[1], src);
  }
  if (!found.size) throw new Error('No attached files found.');
  if (found.size > MAX_ATTACHMENTS) throw new Error(`At most ${MAX_ATTACHMENTS} files per issue.`);
  return { courseId, category, attachments: [...found].map(([url, name]) => ({ url, name })) };
}

/** Builds a file name that cannot leave its folder and has an allowed extension. */
export function safeMaterialName(name, contentType) {
  let base = String(name).split(/[\\/]/).pop().normalize('NFC')
    .replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^[.\s]+/, '').trim().slice(-120);
  const ext = base.includes('.') ? base.split('.').pop().toLowerCase() : '';
  if (Object.hasOwn(MATERIAL_TYPES, ext)) return base;
  const inferred = CONTENT_TYPE_EXT[contentType];
  if (!inferred) throw new Error(`File type not allowed: ${base || 'unnamed'}`);
  base = `${base.replace(/\.$/, '') || 'plik'}.${inferred}`;
  return base;
}

const matchesType = (name, bytes) => MATERIAL_TYPES[name.split('.').pop().toLowerCase()](bytes);

/** Downloads every attachment first, so one bad file means nothing from the issue is saved. */
export async function storeMaterials(body, root, fetchImpl = fetch) {
  const { courseId, category, attachments } = parseMaterialIssue(body);
  const downloads = [];
  for (const { url, name } of attachments) {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`Could not download ${name} (HTTP ${response.status}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error(`${name} is larger than 25 MB.`);
    const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim();
    const safeName = safeMaterialName(name, contentType);
    if (!matchesType(safeName, bytes)) throw new Error(`${safeName}: content does not match its file type.`);
    downloads.push({ safeName, bytes });
  }

  const dir = join(root, 'content', 'materials', courseId, category);
  mkdirSync(dir, { recursive: true });
  let added = 0;
  for (const { safeName, bytes } of downloads) {
    const digest = createHash('sha1').update(bytes).digest('hex').slice(0, 8);
    let target = join(dir, safeName);
    if (existsSync(target)) {
      if (createHash('sha1').update(readFileSync(target)).digest('hex').startsWith(digest)) continue;
      const dot = safeName.lastIndexOf('.');
      target = join(dir, `${safeName.slice(0, dot)}-${digest}${safeName.slice(dot)}`);
      if (existsSync(target)) continue;
    }
    writeFileSync(target, bytes);
    added += 1;
  }
  return { courseId, category, added };
}

/*
 * Function words only: technical terms and SQL keywords appear in both languages
 * and say nothing. Words shared by both languages ("a", "i", "to", "do") are left out.
 */
const POLISH_WORDS = new Set('jest są się nie czy jaki jaka jakie który która które których oraz dla przez jak co na po od ze przy lub ale tak aby jeśli można należy zaznacz poniższych wszystkie tylko'.split(' '));
// "true" and "false" are left out because they are also Java and SQL literals.
const ENGLISH_WORDS = new Set('the of which what following are this that these can will has have was were an does when how using should must given'.split(' '));
const POLISH_LETTERS = /[ąćęłńóśźż]/;

function languageScore(text) {
  const words = String(text).replace(/<[^>]+>/g, ' ').replace(/&\w+;/g, ' ').replace(/```[\s\S]*?```|`[^`]*`/g, ' ').toLowerCase().match(/\p{L}+/gu) ?? [];
  let pl = 0;
  let en = 0;
  for (const word of words) {
    if (POLISH_WORDS.has(word) || POLISH_LETTERS.test(word)) pl += 1;
    else if (ENGLISH_WORDS.has(word)) en += 1;
  }
  return { pl, en };
}

/** Returns 'pl', 'en', or null when the text gives no evidence. Answers are only used when the question itself is unclear. */
export function detectLanguage(question) {
  const stem = languageScore(`${question.q ?? ''}`);
  if (stem.pl !== stem.en) return stem.pl > stem.en ? 'pl' : 'en';
  const rest = languageScore([...(question.a ?? []).map((a) => a.t), question.back ?? ''].join(' '));
  if (rest.pl === rest.en) return null;
  return rest.pl > rest.en ? 'pl' : 'en';
}

/** Marks English questions with l: 'en'. Undecided ones follow the rest of their bank. */
export function tagLanguages(questions) {
  const detected = questions.map(detectLanguage);
  const english = detected.filter((l) => l === 'en').length;
  const polish = detected.filter((l) => l === 'pl').length;
  const fallback = english > polish ? 'en' : 'pl';
  return questions.map((q, i) => ((detected[i] ?? fallback) === 'en' ? { ...q, l: 'en' } : q));
}

const USABLE = /\.(txt|md|pdf|docx|pptx|odt|sxw|html?|rtf|doc|ppt|pps|mht|jpe?g|png|bmp)$/i;

export const isUsable = (path) => USABLE.test(path);

/** Classifies a material by its path. Exams win over colloquia when a path mentions both. */
export function categorize(path) {
  const p = path.toLowerCase();
  if (/egzamin|exam|_e_\d|_e\b/.test(p)) return 'exam';
  if (/kolok|kolos|sprawdzian|_k\d?_|\bkol[ _-]?\d|\/kol\d/.test(p)) return 'colloquium';
  if (/wyk[lł]ad|lecture|slajd|prezentacj|notatk|skrypt/.test(p)) return 'lecture';
  if (/[cć]wicz|laborat|laborki|\blab|zadani|projekt/.test(p)) return 'lab';
  return 'other';
}

/**
 * Reads the `DB` array out of PPJ-Quiz/questions.js. The file is parsed as JSON,
 * never evaluated, so a change in that repo cannot run code during our build.
 */
export function parsePpjQuestions(source) {
  const start = source.indexOf('[', source.indexOf('DB'));
  const end = source.lastIndexOf(']');
  if (start < 0 || end < start) throw new Error('PPJ-Quiz: DB array not found');
  const list = JSON.parse(source.slice(start, end + 1));
  for (const q of list) {
    if (!q.id || !q.q || !Array.isArray(q.opts) || !Number.isInteger(q.a)) {
      throw new Error(`PPJ-Quiz: malformed question ${JSON.stringify(q).slice(0, 80)}`);
    }
  }
  return list;
}

const LIMITS = { questions: 500, text: 20000, answers: 12 };
const SCOPES = ['all', 'colloquium', 'exam'];
const isText = (v, max = LIMITS.text) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const optionalText = (v) => v === undefined || v === null || isText(v);

const MAX_QUESTIONS_FILE = 2 * 1024 * 1024;

/** Extracts and validates the JSON block of a "share questions" issue. Throws on anything unexpected. */
export function parseIssueBody(body) {
  const match = /```json\s*([\s\S]*?)```/.exec(body ?? '');
  if (!match) throw new Error('No ```json block found in the issue body.');
  return validateQuestionsPayload(JSON.parse(match[1]));
}

/**
 * Questions come either inline in a ```json block (small sets) or as an attached
 * .json file (large sets that do not fit in a prefilled issue link).
 */
export async function loadIssueQuestions(body, fetchImpl = fetch) {
  const text = body ?? '';
  if (/```json/.test(text)) return parseIssueBody(text);
  const link = [...text.matchAll(/\[([^\]]*)\]\((https:[^\s)]+)\)/g)]
    .find((m) => ATTACHMENT_URL.test(m[2]) && /\.(json|txt)$/i.test(m[1] || m[2]));
  if (!link) throw new Error('No ```json block or attached .json file found.');
  const response = await fetchImpl(link[2], { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Could not download the attached file (HTTP ${response.status}).`);
  const content = await response.text();
  if (content.length > MAX_QUESTIONS_FILE) throw new Error('The attached file is larger than 2 MB.');
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    throw new Error('The attached file is not valid JSON.');
  }
  return validateQuestionsPayload(data);
}

export function validateQuestionsPayload(data) {
  if (!data || typeof data !== 'object') throw new Error('Expected a JSON object.');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(data.courseId ?? '')) throw new Error('Invalid courseId.');
  if (!optionalText(data.courseName)) throw new Error('Invalid courseName.');
  if (!Array.isArray(data.questions) || !data.questions.length || data.questions.length > LIMITS.questions) {
    throw new Error(`questions must be a list of 1-${LIMITS.questions} items.`);
  }
  const questions = data.questions.map((q, i) => {
    const where = `Question ${i + 1}`;
    if (!isText(q.q)) throw new Error(`${where}: missing text.`);
    if (!optionalText(q.code) || !optionalText(q.why) || !optionalText(q.back)) throw new Error(`${where}: invalid field.`);
    if (q.scope !== undefined && !SCOPES.includes(q.scope)) throw new Error(`${where}: invalid scope.`);
    const answers = q.a ?? [];
    if (!Array.isArray(answers) || answers.length > LIMITS.answers) throw new Error(`${where}: invalid answers.`);
    if (answers.some((a) => !isText(a.t) || typeof a.c !== 'boolean')) throw new Error(`${where}: invalid answer.`);
    if (!q.back && !answers.some((a) => a.c)) throw new Error(`${where}: needs a correct answer or a back side.`);
    return {
      q: q.q,
      f: 'md',
      ...(q.code ? { code: q.code } : {}),
      ...(q.why ? { why: q.why } : {}),
      ...(q.back ? { back: q.back } : {}),
      ...(q.scope ? { scope: q.scope } : {}),
      a: answers.map((a) => ({ t: a.t, c: a.c, f: 'md' })),
    };
  });
  return { courseId: data.courseId, courseName: data.courseName ?? undefined, questions };
}

/** Adds new questions to a content file, skipping exact duplicates. Ids are derived from content. */
export function mergeQuestions(existing, incoming, hash) {
  const questions = [...(existing?.questions ?? [])];
  const known = new Set(questions.map((q) => q.id));
  let added = 0;
  for (const q of incoming.questions) {
    const id = hash(JSON.stringify([q.q, q.code ?? '', q.back ?? '', q.a.map((a) => a.t)]));
    if (known.has(id)) continue;
    known.add(id);
    questions.push({ id, ...q });
    added += 1;
  }
  return {
    file: { courseId: incoming.courseId, courseName: existing?.courseName ?? incoming.courseName, questions },
    added,
  };
}

/**
 * Applies per-question patches to a zdaj-se subject ({ title, data }), mirroring upstream's implodeOverrides step.
 * A patch with an id replaces the fields it lists (answers as a whole list); `removed: true` drops the question.
 * A patch for an unknown id is added as a new question when it has a question and answers, otherwise reported.
 * Returns the patched subject and the ids of patches that matched nothing.
 */
export function applyPatches(subject, patches) {
  const data = [...subject.data];
  const byId = new Map(data.map((q, i) => [String(q.id), i]));
  const removed = new Set();
  const unmatched = [];
  for (const patch of patches) {
    const index = patch.id === undefined || patch.id === null ? undefined : byId.get(String(patch.id));
    if (index === undefined) {
      if (patch.question && patch.answers && !patch.removed) data.push(patch);
      else unmatched.push(String(patch.id));
    } else if (patch.removed) {
      removed.add(index);
    } else {
      const old = data[index];
      data[index] = { ...old, ...patch, id: old.id, comments: [...(old.comments ?? []), ...(patch.comments ?? [])] };
    }
  }
  return { subject: { ...subject, data: data.filter((_, i) => !removed.has(i)) }, unmatched };
}

const PLACEHOLDER = /nie pami[eę]tam|nie znam|co[sś] tam|co[sś] innego|do ustalenia|do weryfikacji|bezsensown|\?\?\?|by[lł]o [lł][aą]cznie|to samo co/i;
const JUNK_HTML = /Mso\w+|gtx-trans|<table|<colgroup|<o:p>/i;
// Images count as text, so answers made only of formula pictures stay distinct.
const plain = (html) => `${html ?? ''}`.replace(/<img[^>]*src="([^"]*)"[^>]*>/gi, ' $1 ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

/** An answer whose HTML holds several non-empty paragraphs or lines is usually several options pasted together. */
const looksMerged = (a) => `${a.t ?? ''}`.split(/<\/p>|<br\s*\/?>\s*<br\s*\/?>/i).filter((part) => /\p{L}{2}/u.test(plain(part))).length > 1;

/** Flags questions that look broken: no text, no or every answer correct, placeholders, pasted Word HTML, merged or repeated options, duplicates. */
export function auditQuestions(questions) {
  const problems = [];
  const seen = new Map();
  for (const q of questions) {
    const flag = (issue) => problems.push({ id: String(q.id), issue });
    const answers = q.a ?? [];
    const text = plain(q.q);
    if (text.replace(/[^\p{L}]/gu, '').length < 5) flag(`no question text: "${text}"`);
    if (answers.length && !q.back) {
      const correct = answers.filter((a) => a.c).length;
      if (!correct) flag('no correct answer');
      else if (correct === answers.length && answers.length > 3) flag('every answer marked correct');
    }
    if ([q.q, ...answers.map((a) => a.t)].some((t) => PLACEHOLDER.test(plain(t)))) flag('placeholder or note instead of content');
    if ([q.q, ...answers.map((a) => a.t)].some((t) => JUNK_HTML.test(t ?? ''))) flag('pasted Word/HTML junk');
    if (answers.some(looksMerged)) flag('several options merged into one answer');
    const texts = answers.map((a) => plain(a.t));
    if (new Set(texts).size < texts.length) flag('two identical answers');
    const key = `${text}|${[...texts].sort().join('|')}`;
    if (seen.has(key)) flag(`duplicate of ${seen.get(key)}`);
    else seen.set(key, String(q.id));
  }
  return problems;
}

const FORMATS = ['html', 'md', 'text'];
/** Bank ids may contain Polish letters ("prawne_aspekty_zarządzania") but never dots or slashes. */
const BANK_ID = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,63}$/u;
const QUESTION_ID = /^[\w-]{1,64}$/;

/**
 * Extracts and validates the JSON block of a "fix question" issue: either a corrected question
 * ({ bank, id, reason, q, a[], back? }) or a removal ({ bank, id, reason, removed: true }).
 * Only zdaj-se banks and questions shared through this site can be fixed.
 */
export function parseFixIssue(body) {
  const match = /```json\s*([\s\S]*?)```/.exec(body ?? '');
  if (!match) throw new Error('No ```json block found in the issue body.');
  const data = JSON.parse(match[1]);
  if (!data || typeof data !== 'object') throw new Error('Expected a JSON object.');
  if (!BANK_ID.test(data.bank ?? '') || /^mined-|^ppj-quiz$/.test(data.bank)) throw new Error('This question bank cannot be fixed here.');
  if (!QUESTION_ID.test(`${data.id ?? ''}`)) throw new Error('Invalid question id.');
  if (!isText(data.reason, 1000)) throw new Error('Say what was wrong (reason).');
  const fix = { bank: data.bank, id: `${data.id}`, reason: data.reason.trim() };
  if (data.removed === true) return { ...fix, removed: true };
  if (!isText(data.q)) throw new Error('Missing question text.');
  if (!FORMATS.includes(data.f)) throw new Error('Invalid question format.');
  if (!optionalText(data.back)) throw new Error('Invalid back side.');
  const answers = data.a ?? [];
  if (!Array.isArray(answers) || answers.length > LIMITS.answers) throw new Error('Invalid answers.');
  if (answers.some((a) => !isText(a?.t) || typeof a.c !== 'boolean' || !FORMATS.includes(a.f))) throw new Error('Invalid answer.');
  if (!data.back && (answers.length < 2 || !answers.some((a) => a.c))) throw new Error('Give at least two answers and mark a correct one.');
  return {
    ...fix,
    q: data.q.trim(),
    f: data.f,
    a: answers.map((a) => ({ t: a.t.trim(), c: a.c, f: a.f })),
    ...(data.back ? { back: data.back.trim() } : {}),
  };
}

/** Turns a fix of a zdaj-se question into a content/overrides patch, on top of an earlier patch for it. */
export function fixToPatch(fix, existing, issue) {
  const base = { id: fix.id, reason: fix.reason, ...(issue ? { issue } : {}) };
  if (fix.removed) return { ...base, removed: true };
  const { removed, ...earlier } = existing ?? {};
  return {
    ...earlier,
    ...base,
    question: fix.q,
    isMarkdown: fix.f === 'md',
    answers: fix.a.map((a) => ({ answer: a.t, correct: a.c, isMarkdown: a.f === 'md' })),
  };
}

/** Applies a fix to a content/questions file. The id stays, so progress on the question is kept. */
export function applyCommunityFix(file, fix) {
  const index = (file?.questions ?? []).findIndex((q) => q.id === fix.id);
  if (index < 0) throw new Error(`Question ${fix.id} is not in this course.`);
  const questions = [...file.questions];
  if (fix.removed) questions.splice(index, 1);
  else {
    const { back, ...old } = questions[index];
    questions[index] = { ...old, q: fix.q, f: fix.f, a: fix.a, ...(fix.back ? { back: fix.back } : {}) };
  }
  return { ...file, questions };
}
