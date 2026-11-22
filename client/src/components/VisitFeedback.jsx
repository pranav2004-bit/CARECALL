import { useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { FormError } from './ui.jsx';

const WORDS = ['', 'Poor', 'Not good', 'OK', 'Good', 'Excellent'];

/** Star rating, "would you recommend" (0–10) and a comment after a completed visit. */
export default function VisitFeedback({ booking, readOnly, onSaved }) {
  const toast = useToast();
  const ref = useRef(null);
  const [rating, setRating] = useState(0);
  const [recommend, setRecommend] = useState(null);
  const [comment, setComment] = useState('');
  const [state, setState] = useState({ pending: false, error: null });
  const fb = booking.feedback;

  // Notification links point at #feedback.
  useEffect(() => {
    if (window.location.hash === '#feedback') ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  if (fb) {
    return (
      <section className="card stack" id="feedback" ref={ref} style={{ '--gap': '6px' }}>
        <h3 style={{ fontFamily: 'var(--font-body)', fontSize: '1rem' }}>{readOnly ? 'Family feedback' : 'Your feedback'}</h3>
        <div aria-label={`${fb.rating} out of 5 stars`} style={{ color: 'var(--accent)', fontSize: '1.3rem', letterSpacing: 2 }}>
          {'★'.repeat(fb.rating)}
          <span style={{ color: 'var(--line-strong)' }}>{'★'.repeat(5 - fb.rating)}</span>
        </div>
        {fb.recommend !== null && <div className="small muted">Would recommend: {fb.recommend}/10</div>}
        {fb.comment && <p style={{ margin: 0 }}>{fb.comment}</p>}
        {!readOnly && <p className="tiny muted">Thank you. Your feedback helps the team improve care.</p>}
      </section>
    );
  }
  if (readOnly) return null;

  const submit = async (e) => {
    e.preventDefault();
    if (!rating) return setState({ pending: false, error: new Error('Choose 1 to 5 stars') });
    setState({ pending: true, error: null });
    try {
      await api(`/bookings/${booking.id}/feedback`, {
        method: 'POST',
        body: { rating, recommend: recommend ?? undefined, comment: comment.trim() || undefined },
      });
      toast('Thank you for your feedback');
      onSaved?.();
    } catch (err) {
      setState({ pending: false, error: err });
    }
  };

  return (
    <form className="card stack" id="feedback" ref={ref} onSubmit={submit} noValidate>
      <h3 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>How was the visit with {booking.professional_name ?? 'the professional'}?</h3>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, '--gap': '4px' }}>
        <legend className="small muted">Your rating</legend>
        <div className="row" role="radiogroup" aria-label="Rating" style={{ '--gap': '4px' }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n > 1 ? 's' : ''}, ${WORDS[n]}`}
              className="btn ghost"
              style={{ padding: 6, minHeight: 48, minWidth: 48 }}
              onClick={() => setRating(n)}
            >
              <Star size={30} fill={n <= rating ? 'var(--accent)' : 'none'} color={n <= rating ? 'var(--accent)' : 'var(--ink-3, #8a948f)'} />
            </button>
          ))}
          {rating > 0 && <span className="strong small">{WORDS[rating]}</span>}
        </div>
      </fieldset>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, '--gap': '6px' }}>
        <legend className="small muted">How likely are you to recommend CareCall to a friend? (0 = not at all, 10 = very likely)</legend>
        <div className="row wrap" style={{ '--gap': '4px' }}>
          {Array.from({ length: 11 }, (_, n) => (
            <label key={n} className="choice" style={{ minWidth: 40 }}>
              <input type="radio" name="recommend" checked={recommend === n} onChange={() => setRecommend(n)} />
              <span className="num">{n}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="stack" style={{ '--gap': '4px' }}>
        <span className="small muted">Anything we should know? (optional)</span>
        <textarea className="textarea" rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      <FormError error={state.error} />
      <div>
        <button className="btn primary" disabled={state.pending}>
          {state.pending && <span className="spinner" />} Send feedback
        </button>
      </div>
    </form>
  );
}
