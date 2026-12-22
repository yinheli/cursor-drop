import { gateModel } from '../core/client';
import { localizeDeviceName } from '../i18n';

import { useApp } from './context';

export function Gate() {
  const { state, client, lang, t } = useApp();
  const model = state.phase === 'authorized' ? null : gateModel(state, lang);
  const hidden = !model;

  return (
    <section
      className="gate"
      data-gate
      aria-live="polite"
      aria-atomic="true"
      hidden={hidden}
    >
      {model ? (
        <div className="gate-card" data-tone={model.tone}>
          <p className="gate-head">
            <i className="gate-dot" aria-hidden="true"></i>
            <span className="gate-kicker">{model.kicker}</span>
          </p>
          <h2 className="gate-title">{model.title}</h2>
          <p className="gate-desc">{model.desc}</p>
          {model.device ? (
            <p className="gate-device">
              <span>{t.gate.deviceLabel}</span>
              <strong>
                {localizeDeviceName(state.deviceName, lang) || t.gate.fallbackDevice}
              </strong>
            </p>
          ) : null}
          {model.actions.length > 0 ? (
            <div className="gate-actions">
              {model.actions.map((action) => (
                <button
                  key={action.action}
                  className={'gate-btn' + (action.ghost ? ' gate-btn--ghost' : '')}
                  type="button"
                  data-gate-retry={action.action === 'retry' ? '' : undefined}
                  data-gate-reload={action.action === 'reload' ? '' : undefined}
                  onClick={() => {
                    if (action.action === 'retry') {
                      client.play('tap');
                      client.retry();
                    } else {
                      client.play('tap');
                      window.location.reload();
                    }
                  }}
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}
          {model.hint ? <p className="gate-hint">{model.hint}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
