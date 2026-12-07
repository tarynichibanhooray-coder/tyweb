'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getBrowserSupabase } from '../../lib/supabaseClient.browser';
import { MIN_DISPLAY_DURATION_MS, MAX_SENTENCE_LENGTH } from '../../lib/randoConfig';
import DailyStyleText from '../../components/DailyStyleText';
import { detectLanguage, getStrings } from '../../lib/i18n';

function mergeSentences(prev, incoming) {
  const byId = new Map(prev.map((s) => [s.id, s]));
  for (const row of incoming) {
    byId.set(row.id, { id: row.id, text: row.text, created_at: row.created_at });
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at)
  );
}

// Each sentence's on-screen start time: its own arrival, unless the previous
// sentence's minimum-display slot hasn't ended yet — in which case it queues
// behind it. So a new sentence replaces one that has already had its minimum
// time immediately. A function of the (shared) sentence list, so every client
// computes the same schedule — except that created_at is capped at this
// client's `now`: a sentence we've received has necessarily been created,
// so if this device's clock runs behind the server's it must not hold the
// new sentence back until the local clock "catches up".
function computeSchedule(sentences, now) {
  const schedule = [];
  let prevEnd = -Infinity;
  for (const s of sentences) {
    const created = Math.min(new Date(s.created_at).getTime(), now);
    const start = Math.max(created, prevEnd);
    schedule.push(start);
    prevEnd = start + MIN_DISPLAY_DURATION_MS;
  }
  return schedule;
}

export default function RandoPage() {
  const supabase = useMemo(() => getBrowserSupabase(), []);
  const [sentences, setSentences] = useState([]); // full ordered history, oldest first
  const [now, setNow] = useState(() => Date.now());

  const fetchHistory = useCallback(async () => {
    const { data, error } = await supabase
      .from('sentences')
      .select('*')
      .order('created_at', { ascending: true })
      .limit(1000);
    if (error) {
      console.error('supabase fetch error', error);
      return;
    }
    setSentences((prev) => mergeSentences(prev, data || []));
  }, [supabase]);

  // initial history
  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // Subscribe to realtime inserts. A websocket push is the steady state, but
  // pushes only cover events that arrive while the channel is actually
  // connected — a drop (sleep, wifi blip, a backgrounded tab's heartbeat
  // timing out) silently loses whatever was inserted during the gap unless
  // we resync on reconnect. `hadDrop` tracks whether the channel has left
  // SUBSCRIBED since we last resynced, so we only refetch when there's
  // actually a gap to close, not on every push.
  useEffect(() => {
    const hadDrop = { current: false };

    const channel = supabase
      .channel('public:sentences')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'sentences' },
        (payload) => {
          const row = payload?.new;
          if (!row) return;
          setSentences((prev) => mergeSentences(prev, [row]));
          setNow(Date.now()); // re-evaluate now, not on the next 1s tick
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (hadDrop.current) {
            hadDrop.current = false;
            fetchHistory();
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDrop.current = true;
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, fetchHistory]);

  // Safety net: the browser's own online/offline signal can beat the
  // realtime heartbeat to detecting a drop, so resync there too.
  useEffect(() => {
    window.addEventListener('online', fetchHistory);
    return () => window.removeEventListener('online', fetchHistory);
  }, [fetchHistory]);

  // Shared clock tick. Forces a re-render every second so the derived active
  // slot (below) is re-evaluated against the current wall clock — the same
  // schedule + the same now means every client lands on the same sentence.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const schedule = useMemo(() => computeSchedule(sentences, now), [sentences, now]);
  let activeIndex = -1;
  for (let i = 0; i < schedule.length; i++) {
    if (schedule[i] <= now) activeIndex = i;
    else break;
  }
  // Clock-skew guard: if this client's clock reads slightly behind the
  // server's (so even the first slot looks like it hasn't started), still
  // show the earliest pending sentence rather than a blank state.
  if (activeIndex === -1 && sentences.length > 0) activeIndex = 0;
  const active = activeIndex >= 0 ? sentences[activeIndex] : null;

  // Submission
  const [input, setInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [showComposer, setShowComposer] = useState(false);
  const [shareStatus, setShareStatus] = useState(null);

  // Hearts: one per sentence per browser, remembered in localStorage (the
  // server rate-limits per IP). The count itself isn't shown — it's
  // collected so favorites can be found later.
  const HEARTED_KEY = 'rando-hearted';
  const [hearted, setHearted] = useState(() => new Set());
  useEffect(() => {
    try {
      setHearted(new Set(JSON.parse(localStorage.getItem(HEARTED_KEY) || '[]')));
    } catch (err) {
      // storage unavailable (private mode etc.) — hearts just won't persist
    }
  }, []);
  const persistHearted = (set) => {
    try {
      localStorage.setItem(HEARTED_KEY, JSON.stringify([...set].slice(-500)));
    } catch (err) {
      // ignore
    }
  };

  // Detected post-mount, not during initial render — navigator isn't
  // available on the server, so reading it during render would mismatch
  // the server-rendered (English) HTML against the client's first paint.
  const [langCode, setLangCode] = useState('en');
  // How many views this viewer has skipped ahead of the shared rotation.
  const [styleOffset, setStyleOffset] = useState(0);
  useEffect(() => {
    setLangCode(detectLanguage());
  }, []);
  const strings = useMemo(() => getStrings(langCode), [langCode]);

  const ERROR_MESSAGES = {
    empty: strings.errorEmpty,
    too_long: strings.errorTooLong,
    server_error: strings.errorServer,
    network: strings.errorNetwork,
  };

  const isHearted = !!active && hearted.has(active.id);

  async function handleHeart() {
    if (!active || hearted.has(active.id)) return;
    const id = active.id;
    const next = new Set([...hearted, id]); // optimistic
    setHearted(next);
    persistHearted(next);
    try {
      const res = await fetch('/api/rando/heart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) throw new Error(`heart failed: ${res.status}`);
    } catch (err) {
      console.error(err);
      setHearted((prev) => {
        const reverted = new Set(prev);
        reverted.delete(id);
        persistHearted(reverted); // idempotent, safe if React runs this twice
        return reverted;
      });
    }
  }

  async function handleShare() {
    const shareData = { title: 'Rando', text: strings.shareText, url: window.location.href };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(window.location.href);
        setShareStatus(strings.copiedLink);
        setTimeout(() => setShareStatus(null), 1800);
      }
    } catch (err) {
      // user cancelled the native share sheet — nothing to surface
    }
  }

  async function submit() {
    setError(null);
    const trimmed = (input || '').trim();
    if (!trimmed) return setError('empty');
    // Basic grapheme-length check on client for UX
    if (Array.from(trimmed).length > MAX_SENTENCE_LENGTH) return setError('too_long');
    setSubmitting(true);
    try {
      const res = await fetch('/api/rando/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'server_error');
      } else {
        setInput('');
        // Not pushed locally (realtime/the DB own the canonical row and
        // created_at), but refetch right away so the submitter's own screen
        // doesn't wait on the realtime push to show it.
        await fetchHistory();
        setNow(Date.now());
      }
    } catch (err) {
      console.error(err);
      setError('network');
    } finally {
      setSubmitting(false);
    }
  }

  const activeText = active ? active.text : '';

  return (
    <div
      style={{
        height: '100vh',
        boxSizing: 'border-box',
        background: '#000',
        color: '#fff',
        fontFamily: 'system-ui, sans-serif',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 32,
      }}
    >
      <div style={{ height: '70vh', width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <DailyStyleText
          text={activeText || strings.emptyState}
          style={{ fontSize: 'clamp(18px, 4vw, 48px)', textAlign: 'center' }}
          styleOffset={styleOffset}
        />
      </div>

      {/* Discreet "next view": skips this viewer ahead to the next style. */}
      <button
        onClick={() => setStyleOffset((o) => o + 1)}
        aria-label={strings.nextView}
        title={strings.nextView}
        style={{
          position: 'fixed',
          right: 14,
          bottom: 14,
          zIndex: 2,
          width: 32,
          height: 32,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'none',
          border: 'none',
          padding: 0,
          color: 'rgba(255,255,255,0.3)',
          cursor: 'pointer',
          transition: 'color 0.25s ease',
        }}
        onMouseEnter={(e) => { e.currentTarget.style.color = 'rgba(255,255,255,0.85)'; }}
        onMouseLeave={(e) => { e.currentTarget.style.color = 'rgba(255,255,255,0.3)'; }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 5l7 7-7 7" />
        </svg>
      </button>

      <div
        style={{
          position: 'fixed',
          bottom: 40,
          left: 0,
          right: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          padding: '0 20px',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'center' }}>
          {!showComposer ? (
            <button
              onClick={() => setShowComposer(true)}
              style={{
                background: 'none',
                border: 'none',
                color: 'rgba(255,255,255,0.5)',
                fontSize: 12,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                cursor: 'pointer',
                padding: '8px 16px',
                transition: 'color 0.25s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = 'rgba(255,255,255,0.95)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = 'rgba(255,255,255,0.5)'; }}
            >
              {strings.writeTrigger}
            </button>
          ) : (
            <>
              <input
                autoFocus
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={strings.placeholder(MAX_SENTENCE_LENGTH)}
                maxLength={MAX_SENTENCE_LENGTH}
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(255,255,255,0.25)',
                  background: 'rgba(255,255,255,0.06)',
                  color: '#fff',
                  width: 360,
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submit();
                  if (e.key === 'Escape') setShowComposer(false);
                }}
              />
              <button
                onClick={submit}
                disabled={submitting}
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(255,255,255,0.25)',
                  background: 'rgba(255,255,255,0.1)',
                  color: '#fff',
                  cursor: 'pointer',
                }}
              >
                {strings.submit}
              </button>
            </>
          )}
          <button
            onClick={handleHeart}
            disabled={!active}
            aria-label={strings.heart}
            aria-pressed={isHearted}
            title={strings.heart}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 36,
              height: 36,
              padding: 0,
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.25)',
              background: 'rgba(255,255,255,0.06)',
              color: isHearted ? '#ff4d8d' : 'rgba(255,255,255,0.6)',
              cursor: active && !isHearted ? 'pointer' : 'default',
              opacity: active ? 1 : 0.4,
              transition: 'color 0.2s ease, background 0.2s ease',
            }}
            onMouseEnter={(e) => {
              if (isHearted) return;
              e.currentTarget.style.color = 'rgba(255,255,255,0.95)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.12)';
            }}
            onMouseLeave={(e) => {
              if (isHearted) return;
              e.currentTarget.style.color = 'rgba(255,255,255,0.6)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.06)';
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill={isHearted ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
          </button>
          <button
            onClick={handleShare}
            aria-label={strings.share}
            title={strings.share}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 36,
              height: 36,
              padding: 0,
              borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.25)',
              background: 'rgba(255,255,255,0.06)',
              color: 'rgba(255,255,255,0.6)',
              cursor: 'pointer',
              transition: 'color 0.2s ease, background 0.2s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = 'rgba(255,255,255,0.95)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.12)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = 'rgba(255,255,255,0.6)';
              e.currentTarget.style.background = 'rgba(255,255,255,0.06)';
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="18" cy="5" r="3" />
              <circle cx="6" cy="12" r="3" />
              <circle cx="18" cy="19" r="3" />
              <line x1="8.6" y1="10.5" x2="15.4" y2="6.5" />
              <line x1="8.6" y1="13.5" x2="15.4" y2="17.5" />
            </svg>
          </button>
        </div>
        {shareStatus && <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12 }}>{shareStatus}</div>}
        {error && <div style={{ color: '#ff6b6b', fontSize: 12 }}>{ERROR_MESSAGES[error] || strings.errorServer}</div>}
      </div>
    </div>
  );
}
