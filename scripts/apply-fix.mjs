#!/usr/bin/env node
/**
 * Used by .github/workflows/fix-question.yml: applies a "fix question" issue.
 * zdaj-se questions get a patch in content/overrides/<bank>/<id>.patch.json;
 * questions shared through this site are changed in content/questions/<course>.json.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyCommunityFix, fixToPatch, parseFixIssue } from './lib.mjs';

const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
const output = (key, value) => appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p, value) => writeFileSync(p, `${JSON.stringify(value, null, 2)}\n`);

try {
  const fix = parseFixIssue(event.issue.body);
  if (fix.bank.startsWith('community-')) {
    const path = join('content', 'questions', `${fix.bank.slice('community-'.length)}.json`);
    if (!existsSync(path)) throw new Error(`There are no shared questions for ${fix.bank}.`);
    writeJson(path, applyCommunityFix(readJson(path), fix));
  } else {
    const dir = join('content', 'overrides', fix.bank);
    const path = join(dir, `${fix.id}.patch.json`);
    mkdirSync(dir, { recursive: true });
    writeJson(path, fixToPatch(fix, existsSync(path) ? readJson(path) : null, event.issue.number));
  }
  output('ok', 'true');
  output('what', fix.removed ? 'removed' : 'fixed');
} catch (error) {
  console.error(error);
  output('ok', 'false');
  // JSON keeps the message on one line, and it is passed to the comment as data.
  output('error', JSON.stringify(String(error.message ?? error)));
}
