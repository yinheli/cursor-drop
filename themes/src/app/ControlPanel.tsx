import { useCallback, useEffect, useRef, useState } from 'react';

import type { InputChannel, InputChannelState } from '../core/client';

import { ScrollWheel } from './ScrollWheel';
import { TouchpadControl } from './TouchpadControl';
import { useApp } from './context';

export function ControlPanel({ active }: { active: boolean }) {
  const { client, state, reportControlError } = useApp();
  const channelRef = useRef<InputChannel | null>(null);
  const reportRef = useRef(reportControlError);
  reportRef.current = reportControlError;
  const [selectionLocked, setSelectionLocked] = useState(false);
  const selectionLockedRef = useRef(false);
  const channelEpochRef = useRef(0);

  const setSelectionLock = useCallback((next: boolean) => {
    if (selectionLockedRef.current === next) return;
    selectionLockedRef.current = next;
    setSelectionLocked(next);
  }, []);

  useEffect(() => {
    if (!active || state.phase !== 'authorized') return;
    const channel = client.openInputChannel();
    channelRef.current = channel;
    let lastCode = '';
    let lastDetail = '';
    let hadError = false;
    let channelReady = false;
    const unsubscribe = channel.subscribe((next: InputChannelState) => {
      if (next.status === 'ready') {
        if (!channelReady) channelEpochRef.current += 1;
        channelReady = true;
      } else {
        channelReady = false;
      }
      if (selectionLockedRef.current && next.status !== 'ready') {
        setSelectionLock(false);
      }
      const code = next.errorCode;
      const detail = next.errorDetail ?? '';
      if (code) {
        hadError = true;
        if (code !== lastCode || detail !== lastDetail) {
          lastCode = code;
          lastDetail = detail;
          reportRef.current(code, detail || null);
        }
      } else if (hadError) {
        hadError = false;
        lastCode = '';
        lastDetail = '';
        reportRef.current(null);
      }
    });
    channel.start();
    return () => {
      if (selectionLockedRef.current) {
        channel.sendDrag('end');
        setSelectionLock(false);
      }
      unsubscribe();
      channel.close();
      if (channelRef.current === channel) channelRef.current = null;
      if (hadError) reportRef.current(null);
    };
  }, [active, state.phase, client, setSelectionLock]);

  return (
    <div
      className={selectionLocked ? 'control-deck is-selecting' : 'control-deck'}
      data-wheel-side={state.wheelSide}
    >
      <ScrollWheel
        active={active}
        channelRef={channelRef}
        selectionLocked={selectionLocked}
        selectionLockedRef={selectionLockedRef}
      />
      <TouchpadControl
        active={active}
        channelRef={channelRef}
        channelEpochRef={channelEpochRef}
        selectionLocked={selectionLocked}
        selectionLockedRef={selectionLockedRef}
        setSelectionLock={setSelectionLock}
      />
    </div>
  );
}
