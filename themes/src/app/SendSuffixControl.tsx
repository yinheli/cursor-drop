import type { SendSuffix } from '../core/client';
import { comboGlyph } from '../core/quickActions';

import { useApp } from './context';

interface SendSuffixControlProps {
  className?: string;
}

export function SendSuffixControl({ className = '' }: SendSuffixControlProps) {
  const { client, state, platform, t, composerRef } = useApp();
  const s = t.suffix;
  const current = state.sendSuffix;
  const enterGlyph = comboGlyph([], 'enter', platform);
  const altEnterGlyph = comboGlyph(['alt'], 'enter', platform);
  const options: Array<{ id: SendSuffix; label: string; title: string }> = [
    { id: 'none', label: s.none, title: s.noneTitle },
    { id: 'enter', label: enterGlyph, title: s.enterTitle },
    { id: 'alt_enter', label: altEnterGlyph, title: s.altEnterTitle },
  ];

  return (
    <div
      className={'suffix-ctl' + (className ? ' ' + className : '')}
      role="group"
      aria-label={s.groupAria}
      data-suffix-ctl
    >
      <span className="suffix-cap" aria-hidden="true">
        {s.label}
      </span>
      {options.map((option) => (
        <button
          key={option.id}
          className="suffix-opt"
          type="button"
          aria-pressed={current === option.id}
          aria-label={option.label + ' ' + option.title}
          title={option.title}
          data-suffix={option.id}
          lang={option.id === 'none' ? undefined : 'en'}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            if (client.getState().sendSuffix === option.id) {
              composerRef.current?.focus({ preventScroll: true });
              return;
            }
            client.setSendSuffix(option.id);
            client.play('tap');
            composerRef.current?.focus({ preventScroll: true });
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
