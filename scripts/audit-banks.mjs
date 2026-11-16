#!/usr/bin/env node
/**
 * Lists questions that look broken in the built banks (public/data/banks), so they can be fixed
 * with content/overrides/<bank>/<id>.patch.json. Run `npm run sync` first.
 *
 *   npm run audit            all banks
 *   npm run audit -- wsi sbd only these banks
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditQuestions } from './lib.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BANKS = join(ROOT, 'public', 'data', 'banks');

if (!existsSync(BANKS)) {
  console.error('No public/data/banks yet. Run `npm run sync` first.');
  process.exit(1);
}

const wanted = process.argv.slice(2);
// Mined questions have no answer key by design, so they are left out.
const files = readdirSync(BANKS)
  .filter((f) => f.endsWith('.json') && !f.startsWith('mined-'))
  .filter((f) => !wanted.length || wanted.includes(f.replace(/\.json$/, '')))
  .sort();

let total = 0;
for (const file of files) {
  const bank = file.replace(/\.json$/, '');
  const questions = JSON.parse(readFileSync(join(BANKS, file), 'utf8'));
  const problems = auditQuestions(questions);
  if (!problems.length) continue;
  const flagged = new Set(problems.map((p) => p.id)).size;
  total += flagged;
  console.log(`\n${bank}: ${flagged} of ${questions.length} questions`);
  for (const { id, issue } of problems) console.log(`  ${id.padEnd(14)} ${issue}`);
}
console.log(total ? `\n${total} questions to check.` : 'Nothing found.');
