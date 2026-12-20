import { bannerZoom } from '../../../../src/banner';

export interface Crop { x: number; y: number; zoom: number }
export interface Frame { width: number; height: number; naturalWidth: number; naturalHeight: number }

const bounded = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 100000) / 100000;

function overflow(frame: Frame, zoom: number) {
  const { width, height, naturalWidth, naturalHeight } = frame;
  const scale = Math.max(width / naturalWidth, height / naturalHeight) * zoom;
  return { x: naturalWidth * scale - width, y: naturalHeight * scale - height };
}

export function pan(start: Crop, frame: Frame, dx: number, dy: number): Crop {
  const extra = overflow(frame, start.zoom);
  return {
    x: extra.x > 0.001 ? bounded(start.x - dx / extra.x) : start.x,
    y: extra.y > 0.001 ? bounded(start.y - dy / extra.y) : start.y,
    zoom: start.zoom
  };
}

// Keep the point under the centre of the frame fixed while scaling.
export function zoomAtCenter(start: Crop, frame: Frame, value: number): Crop {
  const zoom = bannerZoom(Math.round(value * 100) / 100);
  const before = overflow(frame, start.zoom);
  const after = overflow(frame, zoom);
  const axis = (key: 'x' | 'y') => after[key] > 0.001
    ? bounded(0.5 + (start[key] - 0.5) * before[key] * zoom / start.zoom / after[key])
    : 0.5;
  return { x: axis('x'), y: axis('y'), zoom };
}
