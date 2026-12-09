// Loading images/JSON, and preparing sprites: team-colour recolouring and shadow silhouettes.

import { LIVERY_KEYS } from './config.js';

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load image: ${src}`));
    img.src = src;
  });
}

export async function loadJSON(src) {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Could not load ${src}: ${res.status}`);
  return res.json();
}

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function imageData(img) {
  const c = makeCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, img.width, img.height);
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Copy of a car strip with Sparky's three magenta livery keys swapped for a team ramp. */
export function recolour(img, ramp) {
  const data = imageData(img);
  const px = data.data;
  const to = ramp.map(hexToRgb);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    for (let k = 0; k < 3; k++) {
      const key = LIVERY_KEYS[k];
      if (px[i] === key[0] && px[i + 1] === key[1] && px[i + 2] === key[2]) {
        px[i] = to[k][0]; px[i + 1] = to[k][1]; px[i + 2] = to[k][2];
        break;
      }
    }
  }
  const c = makeCanvas(img.width, img.height);
  c.getContext('2d').putImageData(data, 0, 0);
  return c;
}

/** Solid dark silhouette of a sprite, used as the drop shadow (the spec says: no baked shadows). */
export function silhouette(img) {
  const c = makeCanvas(img.width, img.height);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = '#0b0a10';
  ctx.fillRect(0, 0, c.width, c.height);
  return c;
}
