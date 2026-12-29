import { DURATION, clock, sceneOpacityAt } from './timeline';
import { createPhoneUI } from './phoneView';
import { createScreenDom } from './screenDom';
import { createPhone3D, type PhoneColor } from './phone3d';
import { createMacStage } from './macStage';
import { createOverlays } from './overlays';

const FALLBACK_HTML = `<div class="gl-fallback" role="alert" style="display:none">
  <strong>3D 演示暂时无法显示</strong>
  <button type="button">重新加载</button>
</div>`;

function post(type: string) {
  try {
    if (window.parent !== window) window.parent.postMessage({ type, source: 'cursordrop-hero' }, '*');
  } catch { /* ignore */ }
}

export function mountHero(root: HTMLElement, color: PhoneColor, lang: 'zh' | 'en') {
  const query = new URLSearchParams(window.location.search);
  const embed = query.has('embed');
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  root.innerHTML = `<main class="stage hero-embed">
    <div class="canvas-wrap" aria-hidden="true"><canvas class="gl-canvas"></canvas></div>
    ${FALLBACK_HTML}
    <div class="timeline-overlay"></div>
  </main>`;

  const stage = root.querySelector('.stage') as HTMLElement;
  const canvas = root.querySelector('canvas') as HTMLCanvasElement;
  const fallback = root.querySelector('.gl-fallback') as HTMLElement;
  const overlayRoot = root.querySelector('.timeline-overlay') as HTMLElement;
  fallback.querySelector('button')!.addEventListener('click', () => window.location.reload());

  const phone = createPhoneUI(lang);
  const screen = createScreenDom(phone);
  stage.insertBefore(screen.layer, overlayRoot);

  const mac = createMacStage(lang);
  const overlays = createOverlays({ lang });
  overlayRoot.append(mac.el, ...overlays.nodes);

  let failed = false;
  let ready = false;
  let active = true;
  let loopScheduled = false;
  let loopTimer = 0;

  const clearLoop = () => {
    if (loopTimer) window.clearTimeout(loopTimer);
    loopTimer = 0;
    loopScheduled = false;
  };
  const scheduleLoop = () => {
    if (loopScheduled || !ready || !active || document.hidden) return;
    loopScheduled = true;
    loopTimer = window.setTimeout(() => {
      loopScheduled = false;
      loopTimer = 0;
      if (!active || document.hidden) return;
      clock.replay();
    }, 2500);
  };
  const showFallback = () => {
    if (failed) return;
    failed = true;
    fallback.style.display = 'flex';
    post('hero-error');
  };

  const phone3d = createPhone3D({
    canvas,
    screenDom: screen.dom,
    color,
    onReady: () => {
      if (failed) return;
      ready = true;
      post('hero-ready');
      if (active) window.setTimeout(() => { if (active && !document.hidden) clock.play(); }, 150);
    },
    onError: showFallback,
  });

  let lastSceneOp = -1;
  let lastPaused: boolean | null = null;
  const updateAll = () => {
    const paused = !clock.playing;
    if (paused !== lastPaused) {
      lastPaused = paused;
      stage.classList.toggle('is-paused', paused);
    }
    const frame = clock.frame;
    const sceneOp = sceneOpacityAt(frame);
    if (Math.abs(sceneOp - lastSceneOp) > 0.0005) {
      lastSceneOp = sceneOp;
      document.documentElement.style.setProperty('--scene-opacity', sceneOp.toFixed(4));
    }
    const phoneLayerVisible = screen.update(frame);
    if (phoneLayerVisible) phone.update(frame);
    mac.update(frame);
    overlays.update(frame);
    phone3d?.update(frame);

    if (ready && active && !document.hidden && !clock.playing && clock.frame >= DURATION - 1) {
      scheduleLoop();
    }
  };

  const onVisibility = () => {
    if (document.hidden) {
      clearLoop();
      clock.pause();
    } else if (active && ready) {
      if (clock.frame >= DURATION - 1) clock.replay();
      else if (!clock.playing) clock.play();
    }
  };

  window.addEventListener('message', (event) => {
    const data = event.data as { source?: string; type?: string } | null;
    if (!data || data.source !== 'cursordrop-site') return;
    if (data.type === 'hero-pause') {
      active = false;
      clearLoop();
      clock.pause();
    } else if (data.type === 'hero-play') {
      active = true;
      if (ready) {
        if (clock.frame >= DURATION - 1) clock.replay();
        else if (!clock.playing) clock.play();
      }
    }
  });
  document.addEventListener('visibilitychange', onVisibility);

  clock.subscribe(updateAll);
  updateAll();

  window.addEventListener('beforeunload', () => {
    clearLoop();
    phone3d?.dispose();
  });

  if (embed) {
    stage.classList.add('is-embed');
  }
  void phone3d;
}
