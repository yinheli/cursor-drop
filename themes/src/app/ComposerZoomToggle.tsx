import { useApp } from './context';

export function ComposerZoomToggle() {
  const { composerZoomed, toggleComposerZoom, t, client, composerRef } = useApp();
  const label = composerZoomed ? t.composer.zoomOut : t.composer.zoomIn;

  return (
    <div
      className="zoom-group"
      role="group"
      aria-label={t.composer.zoomGroupAria}
      data-composer-zoom-group
    >
      <button
        className="zoom-btn"
        type="button"
        data-composer-zoom-toggle
        data-zoomed={composerZoomed ? 'true' : 'false'}
        aria-controls="composer"
        aria-expanded={composerZoomed}
        aria-label={label}
        title={label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          client.play('tap');
          toggleComposerZoom();
          composerRef.current?.focus({ preventScroll: true });
        }}
      >
        {composerZoomed ? (
          <svg
            viewBox="0 0 24 24"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M4 14h6v6" />
            <path d="M20 10h-6V4" />
            <path d="M14 10l7-7" />
            <path d="M3 21l7-7" />
          </svg>
        ) : (
          <svg
            viewBox="0 0 24 24"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 3h6v6" />
            <path d="M9 21H3v-6" />
            <path d="M21 3l-7 7" />
            <path d="M3 21l7-7" />
          </svg>
        )}
      </button>
    </div>
  );
}
