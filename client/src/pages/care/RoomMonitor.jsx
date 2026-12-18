import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Camera, CheckCircle2, ShieldCheck, Siren } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { api } from '../../lib/api.js';
import { FallDetector } from '../../lib/fallDetector.js';
import { loadPoseDetector } from '../../lib/poseModel.js';
import { useDocumentTitle } from '../../lib/hooks.js';
import { FormError } from '../../components/ui.jsx';

/**
 * Room monitor: a spare phone, tablet or laptop facing the room watches for falls.
 * MoveNet pose detection runs in this browser; video never leaves the device. A detected
 * fall gives the person 10 seconds to tap "I'm OK" before family and the desk are alerted.
 */
const COUNTDOWN_S = 10;
const FRAME_MS = 100;
const EDGES = [
  ['left_shoulder', 'right_shoulder'], ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'], ['left_hip', 'right_hip'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'], ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'], ['right_hip', 'right_knee'], ['right_knee', 'right_ankle'],
];

function beep(ctxRef) {
  try {
    ctxRef.current ??= new AudioContext();
    const ctx = ctxRef.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.2;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.25);
  } catch {
    /* sound is a nicety */
  }
}

export default function RoomMonitor() {
  useDocumentTitle('Room monitor');
  const { body, isSelf, patient } = usePatient();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const run = useRef({ active: false });
  const audioRef = useRef(null);
  const [phase, setPhase] = useState('idle'); // idle → loading → watching → countdown → sent
  const [status, setStatus] = useState('');
  const [count, setCount] = useState(COUNTDOWN_S);
  const [error, setError] = useState(null);

  useEffect(() => () => stop(), []);

  function stop() {
    const r = run.current;
    r.active = false;
    clearInterval(r.timer);
    clearInterval(r.countdown);
    r.stream?.getTracks().forEach((t) => t.stop());
    r.wakeLock?.release?.().catch(() => {});
    r.detector?.dispose?.();
    run.current = { active: false };
  }

  const start = async () => {
    setError(null);
    setPhase('loading');
    setStatus('Starting the camera…');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play();
      setStatus('Loading the pose model (first time takes a few seconds)…');
      const detector = await loadPoseDetector();
      const wakeLock = await navigator.wakeLock?.request('screen').catch(() => null);
      run.current = { active: true, stream, detector, wakeLock, fall: new FallDetector(), busy: false };
      setPhase('watching');
      setStatus('Watching');
      run.current.timer = setInterval(tick, FRAME_MS);
    } catch (err) {
      stop();
      setPhase('idle');
      setStatus('');
      setError(
        new Error(
          err?.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in your browser and try again.'
            : err?.name === 'NotFoundError'
              ? 'No camera was found on this device.'
              : 'Could not start the monitor. Check your internet connection (the pose model downloads on first use) and try again.',
        ),
      );
    }
  };

  async function tick() {
    const r = run.current;
    const video = videoRef.current;
    if (!r.active || r.busy || !video || video.readyState < 2) return;
    r.busy = true;
    try {
      const poses = await r.detector.estimatePoses(video);
      const kps = poses[0]?.keypoints ?? [];
      draw(kps, video);
      if (!kps.length || (poses[0]?.score ?? 1) < 0.2) {
        setStatus('No one in view');
      } else if (r.inCountdown) {
        // keep counting
      } else {
        const res = r.fall.update(performance.now(), kps, video.videoHeight);
        setStatus(res.state === 'possible' ? 'Checking a possible fall…' : 'Watching — person in view');
        if (res.fall) startCountdown();
      }
    } finally {
      r.busy = false;
    }
  }

  function draw(kps, video) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const byName = Object.fromEntries(kps.filter((k) => (k.score ?? 0) > 0.3).map((k) => [k.name, k]));
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#7fd4bd';
    for (const [a, b] of EDGES) {
      if (byName[a] && byName[b]) {
        ctx.beginPath();
        ctx.moveTo(byName[a].x, byName[a].y);
        ctx.lineTo(byName[b].x, byName[b].y);
        ctx.stroke();
      }
    }
  }

  function startCountdown() {
    const r = run.current;
    r.inCountdown = true;
    setPhase('countdown');
    let left = COUNTDOWN_S;
    setCount(left);
    beep(audioRef);
    r.countdown = setInterval(async () => {
      left -= 1;
      setCount(left);
      beep(audioRef);
      if (left <= 0) {
        clearInterval(r.countdown);
        try {
          await api('/monitor/fall', { method: 'POST', body: body({ confidence: 0.8 }) });
          setPhase('sent');
        } catch (err) {
          setError(err);
          setPhase('sent');
        }
      }
    }, 1000);
  }

  const imOk = () => {
    const r = run.current;
    clearInterval(r.countdown);
    r.inCountdown = false;
    r.fall?.reset();
    setPhase('watching');
    setStatus('Watching — alert cancelled');
  };

  const resume = () => {
    const r = run.current;
    r.inCountdown = false;
    r.fall?.reset();
    setError(null);
    setPhase('watching');
    setStatus('Watching');
  };

  const who = isSelf ? 'your' : `${patient?.name?.split(' ')[0] ?? 'their'}’s`;

  return (
    <div className="stack" style={{ '--gap': '18px' }}>
      <Link to="/health" className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 4 }} onClick={stop}>
        <ArrowLeft size={18} /> Health monitor
      </Link>
      <div>
        <div className="small strong" style={{ color: 'var(--accent)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          AI fall detection
        </div>
        <h1>Room monitor</h1>
        <p className="muted" style={{ maxWidth: '62ch', marginTop: 6 }}>
          Place a spare phone, tablet or laptop where it can see {who} room, plugged in. It watches for falls using the camera. The video stays on this device and is never
          uploaded or recorded.
        </p>
      </div>

      <div className="monitor-stage">
        <video ref={videoRef} className="monitor-video" muted playsInline aria-label="Camera view" />
        <canvas ref={canvasRef} className="monitor-canvas" aria-hidden="true" />
        {phase === 'idle' && (
          <div className="monitor-overlay">
            <Camera size={40} />
            <p>The camera is off.</p>
          </div>
        )}
        {phase === 'countdown' && (
          <div className="monitor-overlay alarm" role="alertdialog" aria-live="assertive" aria-label="Fall detected">
            <Siren size={44} />
            <p className="strong" style={{ fontSize: '1.5rem' }}>
              Fall detected
            </p>
            <p>
              Alerting family and the emergency desk in <span className="num strong">{count}</span> s
            </p>
            <button type="button" className="btn lg" onClick={imOk} autoFocus>
              <CheckCircle2 size={22} /> I’m OK — cancel
            </button>
          </div>
        )}
        {phase === 'sent' && (
          <div className="monitor-overlay alarm">
            <Siren size={40} />
            <p className="strong" style={{ fontSize: '1.3rem' }}>
              {error ? 'Could not send the alert — call for help' : 'Alert sent to family and the emergency desk'}
            </p>
            <div className="row wrap" style={{ '--gap': '8px', justifyContent: 'center' }}>
              <a href="tel:108" className="btn">
                Call 108
              </a>
              <button type="button" className="btn" onClick={resume}>
                Resume monitoring
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="row wrap between">
        <span className="row small" style={{ '--gap': '8px' }} aria-live="polite">
          {phase === 'watching' && <span className="badge ok dot">Live</span>}
          {status}
        </span>
        {phase === 'idle' || phase === 'loading' ? (
          <button type="button" className="btn primary lg" onClick={start} disabled={phase === 'loading'}>
            {phase === 'loading' ? <span className="spinner" /> : <Camera size={20} />} Start monitoring
          </button>
        ) : (
          <button
            type="button"
            className="btn"
            onClick={() => {
              stop();
              setPhase('idle');
              setStatus('');
            }}
          >
            Stop monitoring
          </button>
        )}
      </div>
      <FormError error={error} />
      <div className="callout brand small">
        <ShieldCheck size={18} />
        <div>
          Works best with the whole room in view and good light. A fall is a fast drop to the floor where the person stays down for a few seconds — sitting down or lying down in
          bed slowly does not trigger it. This is a safety aid, not a substitute for supervision.
        </div>
      </div>
    </div>
  );
}
