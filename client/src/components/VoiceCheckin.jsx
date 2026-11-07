import { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { usePatient } from '../context/PatientContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { fmtDate } from '../lib/format.js';
import { useApi } from '../lib/hooks.js';
import { analyseReading, detectPitch } from '../lib/voiceAnalysis.js';
import { Badge, FormError } from './ui.jsx';

const HOP_MS = 30;
const MAX_SECONDS = 30;
const FLAG_TEXT = { slower_speech: 'Slower', less_continuous_speech: 'Less continuous', longer_pauses: 'Longer pauses' };

/**
 * Voice check-in: read a short sentence aloud. The browser measures reading pace, pauses and
 * pitch variation; only those numbers are saved. A change against the person's own baseline
 * that persists across check-ins alerts the family — a prompt for a doctor's review, not a
 * diagnosis.
 */
export default function VoiceCheckin() {
  const { q, body } = usePatient();
  const toast = useToast();
  const state = useApi(q('/voice'));
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef(null);

  const prompts = state.data?.prompts ?? {};
  const promptIds = Object.keys(prompts);
  const promptId = promptIds.length ? promptIds[(state.data?.checkins.length ?? 0) % promptIds.length] : null;

  useEffect(() => () => stopStreams(), []);

  function stopStreams() {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    r.stream.getTracks().forEach((t) => t.stop());
    r.ctx.close().catch(() => {});
  }

  const start = async () => {
    setError(null);
    setResult(null);
    if (!navigator.mediaDevices?.getUserMedia) return setError(new Error('This browser cannot record audio.'));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const frames = [];
      const startedAt = Date.now();
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const db = 10 * Math.log10(sum / buf.length + 1e-12);
        frames.push({ db, pitch: detectPitch(buf, ctx.sampleRate) });
        const s = (Date.now() - startedAt) / 1000;
        setElapsed(s);
        if (s >= MAX_SECONDS) finish();
      }, HOP_MS);
      rec.current = { stream, ctx, timer, frames };
      setPhase('recording');
    } catch (err) {
      setError(new Error(err.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow it in your browser settings and try again.' : 'No microphone was found.'));
    }
  };

  async function finish() {
    const r = rec.current;
    if (!r) return;
    stopStreams();
    rec.current = null;
    const wordCount = prompts[promptId].split(/\s+/).length;
    const m = analyseReading(r.frames, { hopMs: HOP_MS, wordCount });
    if (m.error) {
      setPhase('idle');
      return setError(new Error(m.error));
    }
    setPhase('saving');
    try {
      const res = await api('/voice', { method: 'POST', body: body({ promptId, ...m }) });
      setResult(res);
      if (res.alert) toast('Speech pattern change noted', { body: 'Your family has been told; a doctor’s review is suggested.' });
      state.reload();
    } catch (err) {
      setError(err);
    } finally {
      setPhase('idle');
    }
  }

  const checkins = state.data?.checkins ?? [];
  return (
    <section className="card stack" style={{ '--gap': '14px' }}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2>
          <Mic size={18} style={{ verticalAlign: '-3px' }} /> Voice check-in
        </h2>
        <span className="sub">About 15 seconds · no audio is saved</span>
      </div>
      <p className="small muted">
        Read the sentence below aloud at your normal pace. Over time this tracks reading speed and pauses against your own usual pattern — changes can be an early sign
        worth discussing with a doctor.
      </p>
      {promptId && (
        <blockquote className="voice-prompt" aria-live="polite">
          {prompts[promptId]}
        </blockquote>
      )}
      <div className="row wrap" style={{ '--gap': '10px' }}>
        {phase === 'recording' ? (
          <button type="button" className="btn danger" onClick={finish}>
            <Square size={16} /> Stop · {elapsed.toFixed(0)}s
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={start} disabled={!promptId || phase === 'saving'}>
            {phase === 'saving' ? <span className="spinner" /> : <Mic size={18} />} {phase === 'saving' ? 'Measuring…' : 'Start reading'}
          </button>
        )}
        {result && (
          <span className="small">
            {result.checkin.words_per_minute} words/min · {result.checkin.pause_count} pauses{' '}
            {result.flags.length ? <Badge tone="warn">Different from usual</Badge> : result.baseline ? <Badge tone="ok">In your usual range</Badge> : <Badge>Building your baseline</Badge>}
          </span>
        )}
      </div>
      <FormError error={error} />
      {checkins.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th className="right">Words/min</th>
                <th className="right">Speaking</th>
                <th className="right">Avg pause</th>
                <th>Compared with usual</th>
              </tr>
            </thead>
            <tbody>
              {checkins.slice(0, 8).map((c) => (
                <tr key={c.id}>
                  <td className="small nowrap">{fmtDate(c.created_at)}</td>
                  <td className="right num">{c.words_per_minute}</td>
                  <td className="right num">{Math.round(c.speech_ratio * 100)}%</td>
                  <td className="right num">{c.mean_pause_s.toFixed(2)} s</td>
                  <td>{c.flags.length ? c.flags.map((f) => <Badge key={f} tone="warn">{FLAG_TEXT[f]}</Badge>) : <span className="small muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="tiny muted">The first three check-ins set your baseline. Only a change that repeats across check-ins alerts your family. This is not a diagnosis.</p>
    </section>
  );
}
