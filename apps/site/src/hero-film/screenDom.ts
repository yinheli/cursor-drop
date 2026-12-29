import { T, storyFrameAt } from './timeline';
import type { PhoneUIHandle } from './phoneView';

export interface ScreenDomHandle {
  layer: HTMLElement;
  dom: HTMLElement;
  update(frame: number): boolean;
}

function formatTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function createScreenDom(phone: PhoneUIHandle): ScreenDomHandle {
  const layer = document.createElement('div');
  layer.className = 'screen-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.style.display = 'none';
  layer.innerHTML = `<div class="screen-dom">
    <div class="screen-app"></div>
    <div class="screen-status">
      <span class="screen-time"></span>
      <span class="screen-island"><i></i></span>
      <span class="screen-icons">
        <span class="screen-bars"><i style="height:5.5px"></i><i style="height:8.5px"></i><i style="height:11.2px"></i><i style="height:14px"></i></span>
        <svg width="18" height="14" viewBox="0 0 16 12" fill="none"><path d="M1.2 4.2C5 0.6 11 0.6 14.8 4.2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M3.6 6.7C6 4.3 10 4.3 12.4 6.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="9.8" r="1.5" fill="currentColor"/></svg>
        <span class="screen-batt"><b></b></span>
      </span>
    </div>
    <div class="screen-home"></div>
    <div class="screen-glare"></div>
  </div>`;
  const dom = layer.querySelector('.screen-dom') as HTMLElement;
  const app = layer.querySelector('.screen-app') as HTMLElement;
  const timeEl = layer.querySelector('.screen-time') as HTMLElement;
  app.appendChild(phone.root);

  let shown = false;
  let visible = false;
  let lastTime = '';

  const syncTime = () => {
    const t = formatTime();
    if (t !== lastTime) {
      lastTime = t;
      timeEl.textContent = t;
    }
  };
  window.setInterval(syncTime, 4000);
  document.addEventListener('visibilitychange', syncTime);
  syncTime();

  return {
    layer,
    dom,
    update(frame: number) {
      const sf = storyFrameAt(frame);
      const v = frame >= 90 && !(sf >= T.macInStart && sf < T.shot5FadeStart);
      if (v !== shown) {
        shown = v;
        layer.style.display = v ? '' : 'none';
      }
      if (visible !== v) {
        visible = v;
        // phone3d owns screen visibility while WebGL is active; keep safe default
        if (!v) dom.style.visibility = 'hidden';
      }
      return v;
    },
  };
}
