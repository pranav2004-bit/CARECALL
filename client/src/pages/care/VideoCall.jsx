import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Camera, CameraOff, Mic, MicOff, PhoneOff, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSocket } from '../../context/SocketContext.jsx';
import { api } from '../../lib/api.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { ErrorState, LoadingBlock } from '../../components/ui.jsx';

/**
 * Peer-to-peer video consultation (WebRTC). Socket.IO only relays the connection setup;
 * audio and video travel directly between the two browsers. The professional places the
 * call (offerer); the patient or a family member answers.
 */
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  ...(import.meta.env.VITE_TURN_URL
    ? [{ urls: import.meta.env.VITE_TURN_URL, username: import.meta.env.VITE_TURN_USERNAME, credential: import.meta.env.VITE_TURN_CREDENTIAL }]
    : []),
];

const STATUS_TEXT = {
  starting: 'Starting camera…',
  waiting: 'Waiting for the other person to join…',
  connecting: 'Connecting…',
  connected: 'Connected',
  ended: 'Call ended',
  failed: 'Could not connect. Check your internet connection and try again.',
};

export default function VideoCall() {
  const { id } = useParams();
  const { user } = useAuth();
  const { socket } = useSocket();
  const navigate = useNavigate();
  const booking = useApi(`/bookings/${id}`);
  useDocumentTitle('Video consultation');

  const localRef = useRef(null);
  const remoteRef = useRef(null);
  const pcRef = useRef(null);
  const streamRef = useRef(null);
  const [status, setStatus] = useState('starting');
  const [mediaError, setMediaError] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [peerName, setPeerName] = useState(null);
  const isOfferer = user.role === 'professional';

  const teardown = useCallback(() => {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const ready = booking.data && ['assigned', 'in_progress'].includes(booking.data.booking.status) && booking.data.booking.mode === 'video';

  useEffect(() => {
    if (!socket || !ready) return undefined;
    let cancelled = false;
    let connectedLogged = false;

    const newPeer = () => {
      pcRef.current?.close();
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      streamRef.current?.getTracks().forEach((t) => pc.addTrack(t, streamRef.current));
      pc.onicecandidate = (e) => e.candidate && socket.emit('call:ice', { bookingId: id, payload: e.candidate });
      pc.ontrack = (e) => {
        if (remoteRef.current && remoteRef.current.srcObject !== e.streams[0]) remoteRef.current.srcObject = e.streams[0];
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStatus('connected');
          if (!connectedLogged) {
            connectedLogged = true;
            api(`/bookings/${id}/call-connected`, { method: 'POST' }).catch(() => {});
          }
        }
        if (pc.connectionState === 'failed') setStatus('failed');
        if (pc.connectionState === 'disconnected') setStatus('waiting');
      };
      pcRef.current = pc;
      return pc;
    };

    const makeOffer = async () => {
      const pc = newPeer();
      setStatus('connecting');
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit('call:offer', { bookingId: id, payload: offer });
    };

    const onReady = ({ name }) => {
      setPeerName(name);
      if (isOfferer) makeOffer().catch(() => setStatus('failed'));
      else socket.emit('call:ready', { bookingId: id });
    };
    const onOffer = async ({ payload, name }) => {
      if (isOfferer) return;
      setPeerName(name);
      setStatus('connecting');
      const pc = newPeer();
      await pc.setRemoteDescription(payload);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit('call:answer', { bookingId: id, payload: answer });
    };
    const onAnswer = async ({ payload }) => {
      if (isOfferer && pcRef.current && pcRef.current.signalingState === 'have-local-offer') await pcRef.current.setRemoteDescription(payload);
    };
    const onIce = async ({ payload }) => {
      try {
        await pcRef.current?.addIceCandidate(payload);
      } catch {
        /* candidate arrived before the description — safe to ignore */
      }
    };
    const onHangup = () => {
      pcRef.current?.close();
      pcRef.current = null;
      if (remoteRef.current) remoteRef.current.srcObject = null;
      setStatus('waiting');
    };

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (localRef.current) localRef.current.srcObject = stream;
      } catch (err) {
        setMediaError(err.name === 'NotAllowedError' ? 'Camera and microphone permission was denied. Allow access in your browser and reload.' : 'No camera or microphone was found on this device.');
        return;
      }
      socket.on('call:ready', onReady);
      socket.on('call:offer', onOffer);
      socket.on('call:answer', onAnswer);
      socket.on('call:ice', onIce);
      socket.on('call:hangup', onHangup);
      socket.emit('booking:join', id, (ack) => {
        if (!ack?.ok) {
          setStatus('failed');
          return;
        }
        setStatus('waiting');
        socket.emit('call:ready', { bookingId: id });
      });
    })();

    return () => {
      cancelled = true;
      socket.emit('call:hangup', { bookingId: id });
      socket.off('call:ready', onReady);
      socket.off('call:offer', onOffer);
      socket.off('call:answer', onAnswer);
      socket.off('call:ice', onIce);
      socket.off('call:hangup', onHangup);
      socket.emit('booking:leave', id);
      teardown();
    };
  }, [socket, ready, id, isOfferer, teardown]);

  const toggleMic = () => {
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted((m) => !m);
  };
  const toggleCamera = () => {
    streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = cameraOff));
    setCameraOff((c) => !c);
  };
  const hangUp = () => {
    socket?.emit('call:hangup', { bookingId: id });
    teardown();
    setStatus('ended');
    navigate(isOfferer ? `/pro/visits/${id}` : `/bookings/${id}`);
  };

  if (booking.error) return <ErrorState error={booking.error} onRetry={booking.reload} />;
  if (!booking.data) return <LoadingBlock />;
  const b = booking.data.booking;
  const backTo = isOfferer ? `/pro/visits/${id}` : `/bookings/${id}`;

  if (!ready) {
    return (
      <div className="card stack" style={{ maxWidth: 560 }}>
        <h1>Video consultation</h1>
        <p className="muted">{b.mode !== 'video' ? 'This visit is a home visit, not a video consultation.' : `This consultation is ${b.status.replace('_', ' ')}.`}</p>
        <Link to={backTo} className="btn">
          Back to visit
        </Link>
      </div>
    );
  }

  return (
    <div className="stack" style={{ '--gap': '16px' }}>
      <div className="row wrap between">
        <Link to={backTo} className="btn ghost sm" style={{ paddingLeft: 4 }}>
          <ArrowLeft size={18} /> {b.service_name}
        </Link>
        <span className="small muted row" style={{ '--gap': '6px' }}>
          <ShieldCheck size={16} color="var(--ok)" /> Private, peer-to-peer
        </span>
      </div>
      <div className="call-stage">
        <video ref={remoteRef} className="call-remote" autoPlay playsInline aria-label={peerName ? `Video of ${peerName}` : 'Remote video'} />
        {status !== 'connected' && (
          <div className="call-overlay">
            {mediaError ? <p>{mediaError}</p> : <p>{STATUS_TEXT[status]}</p>}
            <p className="small" style={{ opacity: 0.8 }}>
              {isOfferer ? `Patient: ${b.patient_name}` : `With ${b.professional_name ?? 'your doctor'}`}
            </p>
          </div>
        )}
        <video ref={localRef} className="call-local" autoPlay playsInline muted aria-label="Your camera" />
        <div className="call-controls">
          <button type="button" className={`btn icon lg ${muted ? 'danger' : ''}`} onClick={toggleMic} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}>
            {muted ? <MicOff size={22} /> : <Mic size={22} />}
          </button>
          <button type="button" className={`btn icon lg ${cameraOff ? 'danger' : ''}`} onClick={toggleCamera} aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
            {cameraOff ? <CameraOff size={22} /> : <Camera size={22} />}
          </button>
          <button type="button" className="btn danger lg" onClick={hangUp}>
            <PhoneOff size={22} /> End call
          </button>
        </div>
      </div>
    </div>
  );
}
