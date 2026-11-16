import { ArrowLeft, Plus, Send, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoadError, Loading, Message, Rich, useTitle } from '../components/Common';
import { useBank, useCourse } from '../data';
import { useI18n } from '../i18n';
import { fixIssueUrl, type QuestionFix } from '../lib/github';
import { toPlain } from '../lib/rich';
import type { Answer, Bank, RawQuestion } from '../types';

const FIXABLE: Bank['source'][] = ['zdajse', 'community'];
const MAX_ANSWERS = 12;

/** Proposes a correction to a shared question; it reaches the site through a GitHub issue. */
export function FixPage() {
  const { courseId, bankId, questionId } = useParams();
  const { t } = useI18n();
  const { course, loading, error } = useCourse(courseId);
  const bank = course?.banks.find((b) => b.id === bankId) ?? null;
  const { data: questions, error: bankError } = useBank(bank && FIXABLE.includes(bank.source) ? bank.id : null);
  useTitle(t('fix.title'));

  if (error || bankError) return <LoadError />;
  if (loading) return <Loading />;
  if (!course || !bank) return <Message title={t('notfound')}><Link className="btn primary" to="/">{t('notfound.home')}</Link></Message>;
  const back = `/c/${encodeURIComponent(course.id)}`;
  if (!FIXABLE.includes(bank.source)) return <Message title={t('fix.notFixable')}><Link className="btn" to={back}>{t('common.backToCourse')}</Link></Message>;
  if (!questions) return <Loading />;
  const question = questions.find((q) => q.id === questionId);
  if (!question) return <Message title={t('notfound')}><Link className="btn" to={back}>{t('common.backToCourse')}</Link></Message>;

  return (
    <div className="narrow stack">
      <header>
        <Link className="back-link" to={back}><ArrowLeft size={16} aria-hidden /> {course.code}</Link>
        <h1>{t('fix.title')}</h1>
        <p className="lead">{t('fix.lead')}</p>
      </header>
      <FixForm key={question.id} bank={bank} question={question} />
    </div>
  );
}

const plainQuestion = (q: string, a: Answer[], back: string | undefined, f: RawQuestion['f']) =>
  [toPlain(q, f), ...a.map((x) => `- [${x.c ? 'x' : ' '}] ${toPlain(x.t, x.f)}`), ...(back ? [`→ ${toPlain(back, f)}`] : [])].join('\n');

function FixForm({ bank, question }: { bank: Bank; question: RawQuestion }) {
  const { t } = useI18n();
  const format = question.f;
  const [text, setText] = useState(question.q);
  const [answers, setAnswers] = useState<Answer[]>(question.a ?? []);
  const [back, setBack] = useState(question.back ?? '');
  const [reason, setReason] = useState('');
  const [removed, setRemoved] = useState(false);
  const [problem, setProblem] = useState('');
  const [sent, setSent] = useState(false);
  const isCard = !question.a?.length && !!question.back;

  const patch = (index: number, value: Partial<Answer>) => setAnswers(answers.map((a, i) => (i === index ? { ...a, ...value } : a)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const filled = answers.map((a) => ({ ...a, t: a.t.trim() })).filter((a) => a.t);
    if (!reason.trim()) return setProblem(t('fix.needReason'));
    if (!removed) {
      if (!text.trim()) return setProblem(t('add.needText'));
      if (isCard ? !back.trim() : filled.length < 2 || !filled.some((a) => a.c)) return setProblem(t(isCard ? 'add.needBack' : 'add.needAnswers'));
      const same = text.trim() === question.q.trim() && back.trim() === (question.back ?? '').trim()
        && JSON.stringify(filled.map(({ t: x, c }) => [x, c])) === JSON.stringify((question.a ?? []).map(({ t: x, c }) => [x.trim(), c]));
      if (same) return setProblem(t('fix.unchanged'));
    }
    const fix: QuestionFix = removed
      ? { bank: bank.id, id: question.id, reason: reason.trim(), removed: true }
      : { bank: bank.id, id: question.id, reason: reason.trim(), q: text.trim(), f: format, a: filled, ...(isCard ? { back: back.trim() } : {}) };
    const summary = [
      `**${bank.title}** (\`${bank.id}\`), ${t('fix.summary.question')} \`${question.id}\``,
      `**${t('fix.summary.reason')}:** ${reason.trim()}`,
      `**${t('fix.summary.before')}:**\n\`\`\`\n${plainQuestion(question.q, question.a ?? [], question.back, format)}\n\`\`\``,
      removed ? `**${t('fix.summary.removed')}**` : `**${t('fix.summary.after')}:**\n\`\`\`\n${plainQuestion(text, filled, isCard ? back : undefined, format)}\n\`\`\``,
    ].join('\n\n');
    setProblem('');
    setSent(true);
    window.open(fixIssueUrl(fix, summary), '_blank', 'noopener');
  };

  return (
    <form className="panel stack" onSubmit={submit}>
      <span className="tag">{bank.title}</span>
      <label className="check"><input type="checkbox" checked={removed} onChange={(e) => setRemoved(e.target.checked)} /> {t('fix.remove')}</label>
      {!removed && (
        <>
          <label className="field">
            <span className="label">{t('add.question')}</span>
            <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} />
          </label>
          <p className="hint left">{t('fix.format', { f: format.toUpperCase() })}</p>
          <div className="preview"><span className="label">{t('add.preview')}</span><Rich text={text} format={format} /></div>
          {isCard ? (
            <label className="field">
              <span className="label">{t('add.back')}</span>
              <textarea className="input" rows={3} value={back} onChange={(e) => setBack(e.target.value)} />
            </label>
          ) : (
            <fieldset className="answers">
              <legend className="label">{t('add.answers')} <small>{t('add.answersHint')}</small></legend>
              {answers.map((a, i) => (
                <div key={i} className="answer-row">
                  <input type="checkbox" checked={a.c} onChange={(e) => patch(i, { c: e.target.checked })} aria-label={t('add.answersHint')} />
                  <input className="input" value={a.t} onChange={(e) => patch(i, { t: e.target.value })} placeholder={t('add.answerPh', { n: i + 1 })} spellCheck={false} />
                  <button type="button" className="icon-btn" onClick={() => setAnswers(answers.filter((_, x) => x !== i))} aria-label={t('common.delete')}><X size={15} aria-hidden /></button>
                </div>
              ))}
              {answers.length < MAX_ANSWERS && <button type="button" className="text-btn" onClick={() => setAnswers([...answers, { t: '', c: false, f: format }])}><Plus size={14} aria-hidden /> {t('add.addAnswer')}</button>}
            </fieldset>
          )}
        </>
      )}
      <label className="field">
        <span className="label">{t('fix.reason')}</span>
        <textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('fix.reasonPh')} />
      </label>
      {problem && <p className="alert" role="alert">{problem}</p>}
      {sent && <p className="notice" role="status">{t('fix.sent')}</p>}
      <div className="row">
        <button className="btn primary"><Send size={15} aria-hidden /> {t('fix.submit')}</button>
      </div>
    </form>
  );
}
