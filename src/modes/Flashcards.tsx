import { ChevronLeft, ChevronRight, Shuffle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CardBack, CardFront, Message, ProgressBar, useKeys } from '../components/Common';
import { buzz, useSwipe } from '../components/useSwipe';
import { useI18n } from '../i18n';
import { shuffle } from '../lib/text';
import { countStudied } from '../store';
import type { Card } from '../types';
import type { ModeProps } from './types';

export function Flashcards({ pool, backTo }: ModeProps) {
  const { t } = useI18n();
  const [deck, setDeck] = useState<Card[]>(() => shuffle(pool));
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<Record<string, boolean>>({});

  const done = index >= deck.length;
  const card = deck[index];
  const upcoming = deck[index + 1];
  const knownCount = Object.values(known).filter(Boolean).length;

  const go = (next: number) => {
    setFlipped(false);
    setIndex(Math.max(0, next));
  };
  const swipe = useSwipe(index, (direction) => mark(direction > 0));
  // Throw the card right (know) or left (not yet), then deal the next one.
  const mark = (value: boolean) => {
    if (!swipe.flyOut(value ? 1 : -1, () => go(index + 1))) return;
    buzz(value ? 12 : 20);
    setKnown((k) => ({ ...k, [card.id]: value }));
    countStudied();
  };
  const flip = () => {
    if (swipe.consumeDrag()) return;
    buzz(6);
    setFlipped((f) => !f);
  };
  const restart = (cards: Card[]) => {
    setDeck(shuffle(cards));
    setKnown({});
    go(0);
  };

  useKeys((e) => {
    if (done) return;
    if (e.code === 'Space') {
      e.preventDefault();
      buzz(6);
      setFlipped((f) => !f);
    } else if (e.key === 'ArrowRight') go(Math.min(index + 1, deck.length - 1));
    else if (e.key === 'ArrowLeft') go(index - 1);
  });

  if (done) {
    const unknown = deck.filter((c) => !known[c.id]);
    return (
      <Message title={t('flash.done')}>
        <p>{t('flash.result', { a: deck.length - unknown.length, b: deck.length })}</p>
        <div className="row center">
          {unknown.length > 0 && <button type="button" className="btn primary" onClick={() => restart(unknown)}>{t('flash.repeatUnknown', { n: unknown.length })}</button>}
          <button type="button" className="btn" onClick={() => restart(pool)}>{t('common.again')}</button>
          <Link className="btn" to={backTo}>{t('common.backToCourse')}</Link>
        </div>
      </Message>
    );
  }

  return (
    <>
      <div className="study-bar">
        <span className="muted">{t('study.progress', { a: index + 1, b: deck.length })}</span>
        <ProgressBar value={index} max={deck.length} />
        <span key={knownCount} className={`tally ${knownCount ? 'pop' : ''}`} title={t('flash.result', { a: knownCount, b: deck.length })}>✓ {knownCount}</span>
        <button type="button" className="icon-btn" onClick={() => restart(deck)} title={t('flash.shuffle')} aria-label={t('flash.shuffle')}><Shuffle size={16} aria-hidden /></button>
      </div>
      <div className="deck" ref={swipe.deck}>
        {upcoming && (
          <div key={index + 1} className="flip-face deck-next" aria-hidden="true">
            <span className="flip-content"><CardFront card={upcoming} /></span>
          </div>
        )}
        {/* Keyed so a new card starts face up instead of flipping back and showing its answer. */}
        <button key={index} type="button" className={`flip swipe ${flipped ? 'flipped' : ''}`} onClick={flip} aria-label={t('flash.flip')} {...swipe.handlers}>
          <span className="swipe-tint" aria-hidden="true" />
          <span className="swipe-stamp true" aria-hidden="true">{t('flash.know')}</span>
          <span className="swipe-stamp false" aria-hidden="true">{t('flash.dontKnow')}</span>
          <span className="flip-inner">
            <span className="flip-face front"><span className="flip-content"><CardFront card={card} /></span></span>
            <span className="flip-face back"><span className="flip-content"><CardBack card={card} fixLink={false} /></span></span>
          </span>
        </button>
      </div>
      <p className="hint touch-only">{t('flash.swipe')}</p>
      <p className="hint no-touch">{t('flash.hint')}</p>
      <div className="row center">
        <button type="button" className="icon-btn big" disabled={index === 0} onClick={() => go(index - 1)} aria-label={t('common.prev')}><ChevronLeft aria-hidden /></button>
        <button type="button" className="btn bad" onClick={() => mark(false)}>{t('flash.dontKnow')}</button>
        <button type="button" className="btn good" onClick={() => mark(true)}>{t('flash.know')}</button>
        <button type="button" className="icon-btn big" disabled={index === deck.length - 1} onClick={() => go(index + 1)} aria-label={t('common.next')}><ChevronRight aria-hidden /></button>
      </div>
    </>
  );
}
