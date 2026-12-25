import { gateCopy, getLanguage, type Language } from '../i18n';

import type { ClientState } from './client';

export interface GateAction {
  label: string;
  action: string;
  ghost?: boolean;
}

export interface GateModel {
  tone: 'wait' | 'ok' | 'fail' | 'idle';
  kicker: string;
  title: string;
  desc: string;
  device: boolean;
  actions: GateAction[];
  hint: string;
}

export function gateModel(state: ClientState, language?: Language): GateModel | null {
  const g = gateCopy[language ?? getLanguage()];
  const actions = g.actions;
  if (state.phase === 'boot') {
    return {
      tone: 'wait',
      kicker: g.boot.kicker,
      title: g.boot.title,
      desc: g.boot.desc,
      device: false,
      actions: [],
      hint: '',
    };
  }
  if (state.phase === 'gate') {
    if (state.sessionError === 'offline') {
      return {
        tone: 'fail',
        kicker: g.gateOffline.kicker,
        title: g.gateOffline.title,
        desc: g.gateOffline.desc,
        device: true,
        actions: [{ label: actions.retry, action: 'retry' }],
        hint: '',
      };
    }
    if (state.sessionError === 'http') {
      return {
        tone: 'fail',
        kicker: g.gateHttp.kicker,
        title: g.gateHttp.title,
        desc: g.gateHttp.desc,
        device: true,
        actions: [{ label: actions.retry, action: 'retry' }],
        hint: '',
      };
    }
    if (state.gateReason === 'reapproval' || state.gateReason === 'unauthorized') {
      return {
        tone: 'fail',
        kicker: g.gateReauth.kicker,
        title: g.gateReauth.title,
        desc: g.gateReauth.desc,
        device: true,
        actions: [{ label: actions.reload, action: 'reload' }],
        hint: g.gateReauth.hint,
      };
    }
    return {
      tone: 'idle',
      kicker: g.gateIdle.kicker,
      title: g.gateIdle.title,
      desc: g.gateIdle.desc,
      device: true,
      actions: [{ label: actions.reload, action: 'reload' }],
      hint: g.gateIdle.hint,
    };
  }
  if (state.phase === 'pairing') {
    const p = state.pairing || { status: 'starting' };
    if (p.status === 'starting') {
      return {
        tone: 'wait',
        kicker: g.pairingStarting.kicker,
        title: g.pairingStarting.title,
        desc: g.pairingStarting.desc,
        device: true,
        actions: [],
        hint: '',
      };
    }
    if (p.status === 'pending') {
      return {
        tone: 'wait',
        kicker: g.pairingPending.kicker,
        title: g.pairingPending.title,
        desc: g.pairingPending.desc,
        device: true,
        actions: [{ label: actions.retryPair, action: 'retry', ghost: true }],
        hint: g.pairingPending.hint,
      };
    }
    if (p.status === 'approved') {
      return {
        tone: 'ok',
        kicker: g.pairingApproved.kicker,
        title: g.pairingApproved.title,
        desc: g.pairingApproved.desc,
        device: true,
        actions: [],
        hint: '',
      };
    }
    if (p.status === 'denied') {
      return {
        tone: 'fail',
        kicker: g.pairingDenied.kicker,
        title: g.pairingDenied.title,
        desc: g.pairingDenied.desc,
        device: true,
        actions: [{ label: actions.retryPair, action: 'retry' }],
        hint: '',
      };
    }
    if (p.status === 'expired') {
      return {
        tone: 'fail',
        kicker: g.pairingExpired.kicker,
        title: g.pairingExpired.title,
        desc: g.pairingExpired.desc,
        device: true,
        actions: [{ label: actions.retryPair, action: 'retry' }],
        hint: '',
      };
    }
    if (p.status === 'invalid') {
      return {
        tone: 'fail',
        kicker: g.pairingInvalid.kicker,
        title: g.pairingInvalid.title,
        desc: g.pairingInvalid.desc,
        device: true,
        actions: [
          { label: actions.tryAgain, action: 'retry' },
          { label: actions.reload, action: 'reload', ghost: true },
        ],
        hint: '',
      };
    }
    if (p.status === 'offline') {
      return {
        tone: 'fail',
        kicker: g.pairingOffline.kicker,
        title: g.pairingOffline.title,
        desc: g.pairingOffline.desc,
        device: true,
        actions: [{ label: actions.retry, action: 'retry' }],
        hint: '',
      };
    }
    return {
      tone: 'fail',
      kicker: g.pairingError.kicker,
      title: g.pairingError.title,
      desc: g.pairingError.desc,
      device: true,
      actions: [{ label: actions.retry, action: 'retry' }],
      hint: '',
    };
  }
  return null;
}

export function gateKey(state: ClientState): string {
  if (state.phase === 'authorized') return '';
  return [
    state.phase,
    state.pairing ? state.pairing.status : '',
    state.sessionError || '',
    state.gateReason || '',
    state.deviceName || '',
  ].join('|');
}

