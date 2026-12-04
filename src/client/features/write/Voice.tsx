import { useEffect, useState } from 'react';
import { sameRef, type ChatRef, type ToClient, type VoiceState } from '@/shared';
import type { Post } from '@/client/services/toServer';

const TITLES: Record<VoiceState, string> = {
  idle: 'Speak instead of typing: press, talk, press again. The words go into the box.',
  listening: 'Listening. Press again to stop: the words go into the box.',
  working: 'Turning your words into text…',
  'needs-model': 'Speak instead of typing: the speech model must be downloaded once first.',
  downloading: 'Downloading the speech model…',
};

// 🎤 for one chat's box. Elaia records and turns it into words; `onText` puts them in the box.
export function useVoice(threadRef: ChatRef, post: Post, onText: (text: string) => void) {
  const [state, setState] = useState<VoiceState>('idle');
  const [says, setSays] = useState<string | null>(null);
  useEffect(() => {
    const onMessage = (event: MessageEvent<ToClient>) => {
      const m = event.data;
      if (m.type !== 'voice' || !sameRef(m.ref, threadRef)) return;
      setState(m.state);
      setSays(m.says ?? null);
      if (m.text) onText(m.text);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [threadRef.project, threadRef.thread, onText]);
  const press = () => {
    setSays(null);
    post({ type: state === 'listening' ? 'voice-stop' : 'voice-start', ...threadRef });
  };
  const fetchModel = () => post({ type: 'voice-model', ...threadRef });
  return { state, says, press, fetchModel };
}

export function VoiceButton({ voice }: { voice: ReturnType<typeof useVoice> }) {
  const { state } = voice;
  const busy = state === 'working' || state === 'downloading';
  return (
    <button
      className={state === 'listening' ? 'bar-icon voice listening' : 'bar-icon voice'}
      aria-label={state === 'listening' ? 'Stop listening' : 'Speak'}
      aria-pressed={state === 'listening'}
      title={TITLES[state]}
      disabled={busy}
      onClick={voice.press}
    >
      {busy ? '…' : '🎤'}
    </button>
  );
}

// Under the box: what 🎤 needs from you, or what went wrong, and the one-time download.
export function VoiceNote({ voice }: { voice: ReturnType<typeof useVoice> }) {
  if (!voice.says && voice.state !== 'needs-model') return null;
  return (
    <p className="small voice-note">
      {voice.says}
      {voice.state === 'needs-model' && (
        <button className="link" onClick={voice.fetchModel}>
          Download it (148 MB)
        </button>
      )}
    </p>
  );
}
