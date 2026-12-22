import { Modal } from './Modal';
import { useApp } from './context';

export function SoundDialog() {
  const { state, client, copy, t, soundOpen, closeSound } = useApp();
  const sound = state.sound;
  const on = sound.on;
  const pct = Math.round(sound.level * 100);

  return (
    <Modal open={soundOpen} id="soundDialog" className="modal sound-dialog" onClose={closeSound}>
      <div className="modal-panel sound-panel">
        <header className="modal-head">
          <div>
            <p className="modal-kicker">{t.sound.kicker}</p>
            <h2 id="soundTitle">{t.sound.title}</h2>
          </div>
          <button
            className="close-btn"
            type="button"
            data-close-dialog
            aria-label={t.sound.closeAria}
            onClick={closeSound}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>
        <p className="modal-desc">{copy.soundDescription}</p>
        <div className="setting-row">
          <div>
            <strong>{t.sound.switchLabel}</strong>
            <span data-sound-switch-label>{t.sound.switchState(on)}</span>
          </div>
          <button
            className="switch"
            type="button"
            role="switch"
            aria-checked={on ? 'true' : 'false'}
            aria-label={t.sound.switchAria}
            data-sound-switch
            onClick={() => {
              const next = !client.getState().sound.on;
              client.setSound({ on: next });
              if (next) client.play('tap');
            }}
          >
            <i></i>
          </button>
        </div>
        <div className="volume-block">
          <div className="volume-head">
            <label htmlFor="soundLevel">{t.sound.volume}</label>
            <output htmlFor="soundLevel" data-volume-out>
              {pct}%
            </output>
          </div>
          <input
            id="soundLevel"
            type="range"
            min="5"
            max="100"
            step="5"
            value={pct}
            data-sound-level
            onChange={(event) => {
              client.setSound({ level: Number(event.target.value) / 100 });
            }}
            onMouseUp={() => client.play('tap')}
            onTouchEnd={() => client.play('tap')}
          />
          <div className="volume-ends">
            <span>{t.sound.softest}</span>
            <span>{t.sound.clear}</span>
          </div>
        </div>
        <button
          className="preview-btn"
          type="button"
          data-preview-sound
          disabled={!on}
          onClick={() => {
            if (client.getState().sound.on) client.play('delivered');
          }}
        >
          {on ? t.sound.preview : t.sound.previewOff}
        </button>
        <p className="modal-foot">{t.sound.foot}</p>
      </div>
    </Modal>
  );
}
