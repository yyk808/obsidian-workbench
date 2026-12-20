import { Notice, setIcon, TFile } from 'obsidian';
import { applyBannerCrop, bannerLink } from '../../../../src/banner';
import type BannersPlugin from './main';
import type { IBannerMetadata } from './MetaManager';
import { pan, zoomAtCenter, type Crop, type Frame } from './Crop';

function parseSource(plugin: BannersPlugin, src: string, path: string): string {
  const link = bannerLink(src);
  if (/^https?:\/\//i.test(link)) return link;
  const file = plugin.metadataCache.getFirstLinkpathDest(link, path)
    ?? plugin.vault.getAbstractFileByPath(link.replace(/^\//, ''));
  return file instanceof TFile ? plugin.vault.getResourcePath(file) : link;
}

const same = (a: Crop, b: Crop) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;

export default function buildBanner(
  plugin: BannersPlugin, data: IBannerMetadata, filepath: string, wrapper: HTMLElement,
  contentEl: HTMLElement, isEmbed = false
): [HTMLElement[], () => void, (crop: Crop) => void] {
  const doc = contentEl.ownerDocument;
  const message = doc.createElement('div');
  message.className = 'banner-message';
  message.innerHTML = '<div class="spinner"><div class="bounce1"></div><div class="bounce2"></div><div class="bounce3"></div></div>';
  const img = doc.createElement('img');
  img.className = 'banner-image full-width';
  img.alt = '';
  img.draggable = false;
  img.onload = () => wrapper.classList.add('loaded');
  img.onerror = () => {
    message.textContent = '横幅图片加载失败，请检查图片链接或重新选择图片。';
    wrapper.classList.add('error');
  };
  img.src = parseSource(plugin, data.src, filepath);
  applyBannerCrop(img, data);
  const file = plugin.vault.getAbstractFileByPath(filepath);
  if (isEmbed || data.lock || !(file instanceof TFile)) {
    return [[message, img], () => {}, crop => applyBannerCrop(img, crop)];
  }

  const controller = new AbortController();
  const { signal } = controller;
  const tools = doc.createElement('div');
  tools.className = 'banner-crop-tools';
  const slider = doc.createElement('input');
  slider.type = 'range';
  slider.min = '100';
  slider.max = '400';
  slider.step = '1';
  slider.setAttribute('aria-label', '缩放横幅');
  const scale = doc.createElement('span');
  const reset = doc.createElement('button');
  reset.type = 'button';
  reset.setAttribute('aria-label', '重置横幅构图');
  setIcon(reset, 'rotate-ccw');
  tools.append(slider, scale, reset);

  const grip = doc.createElement('div');
  grip.className = 'banner-crop-grip';
  grip.title = '向外拖动放大，向内拖动缩小';
  setIcon(grip, 'move-diagonal-2');
  wrapper.classList.add('can-adjust');
  wrapper.classList.toggle('draggable', plugin.holdingDragModKey);
  wrapper.classList.toggle('can-touch', plugin.settings.allowMobileDrag);
  wrapper.title = '拖动调整位置，拖动右下角缩放';
  let saved: Crop = { x: data.x, y: data.y, zoom: data.zoom };
  let current = saved;
  const show = (crop: Crop) => {
    current = crop;
    applyBannerCrop(img, crop);
    slider.value = String(Math.round(crop.zoom * 100));
    scale.textContent = slider.value + '%';
    slider.setAttribute('aria-valuetext', scale.textContent);
  };
  show(saved);
  const sync = ({ x, y, zoom }: Crop) => {
    if (same(saved, { x, y, zoom })) return;
    saved = { x, y, zoom };
    show(saved);
  };
  const commit = async () => {
    if (same(saved, current)) return;
    const previous = saved;
    saved = current;
    try {
      await plugin.metaManager.upsertBannerData(file, current);
    } catch (error) {
      saved = previous;
      show(saved);
      new Notice('横幅构图保存失败：' + String(error));
    }
  };
  const frame = (): Frame => ({
    width: wrapper.clientWidth, height: wrapper.clientHeight,
    naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight
  });

  // Keep native slider keyboard controls and do not hand the gesture to CodeMirror.
  for (const event of ['pointerdown', 'mousedown', 'click', 'keydown']) {
    tools.addEventListener(event, e => e.stopPropagation(), { signal });
  }
  slider.oninput = () => show(zoomAtCenter(saved, frame(), Number(slider.value) / 100));
  slider.onchange = () => void commit();
  reset.onclick = () => { show({ x: 0.5, y: 0.5, zoom: 1 }); void commit(); };

  // The frame owns the gesture. The normal note-image resizer must not wrap
  // the underlying image or change its cover dimensions during a drag.
  let drag: { id: number; x: number; y: number; start: Crop; frame: Frame; resize: boolean } | undefined;
  wrapper.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || !img.naturalWidth || !wrapper.clientWidth || drag) return;
    if (e.pointerType === 'touch' ? !plugin.settings.allowMobileDrag : !plugin.holdingDragModKey) return;
    e.preventDefault();
    e.stopPropagation();
    wrapper.setPointerCapture(e.pointerId);
    drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY, start: current,
      frame: frame(), resize: grip.contains(e.target as Node)
    };
    wrapper.classList.add('is-adjusting');
  }, { signal });
  const move = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    if (e.type === 'pointermove' && !(e.buttons & 1)) return cancel();
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    const { start, frame: box } = drag;
    show(drag.resize
      ? zoomAtCenter(start, box, start.zoom + (dx + dy) / 180)
      : pan(start, box, dx, dy));
  };
  const cancel = () => {
    if (!drag) return;
    drag = undefined;
    wrapper.classList.remove('is-adjusting');
    show(saved);
  };
  const finish = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return;
    if (e.type === 'pointercancel') return cancel();
    move(e);
    drag = undefined;
    wrapper.classList.remove('is-adjusting');
    void commit();
  };
  doc.addEventListener('pointermove', move, { capture: true, signal });
  doc.addEventListener('pointerup', finish, { capture: true, signal });
  doc.addEventListener('pointercancel', finish, { capture: true, signal });
  // Chromium can release capture while the button is still down. Continue
  // tracking on the document until pointerup, cancellation or window blur.
  doc.defaultView?.addEventListener('blur', cancel, { signal });
  return [[message, img, tools, grip], () => controller.abort(), sync];
}
