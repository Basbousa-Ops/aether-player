import type { CinemaAdjustConfig, CinemaLookId } from './cinemaConfig';
import { hexToRgb } from './format';

export interface CinemaLookRenderState {
  timeSec: number;
  bass: number;
  spectrum: number[];
  accent: string;
  secondary: string;
  adjust: CinemaAdjustConfig;
  coverImage?: HTMLImageElement | null;
  isThumb?: boolean;
}

export interface CinemaPalette {
  rgbA: [number, number, number];
  rgbB: [number, number, number];
  hexA: string;
  hexB: string;
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function hslToRgbTuple(h: number, s: number, l: number): [number, number, number] {
  const hn = (((h % 360) + 360) % 360) / 360;
  if (s <= 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

function rgbToHslTuple(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function rgbToHexStr(r: number, g: number, b: number): string {
  const toHex = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function resolveCinemaPalette(
  adjust: CinemaAdjustConfig,
  accent: string,
  secondary: string,
  timeSec = 0
): CinemaPalette {
  const colorShift = (adjust.colorChanges / 100) * Math.sin(timeSec * 0.45) * 42;
  const strength = Math.max(0.1, adjust.colorStrength / 100);

  let rgbA: [number, number, number];
  let rgbB: [number, number, number];

  if (adjust.colorMode === 'custom') {
    const sat = clamp01(0.76 * Math.min(1.2, strength));
    rgbA = hslToRgbTuple(adjust.firstHue + colorShift, sat, 0.62);
    rgbB = hslToRgbTuple(adjust.secondHue + colorShift * 0.85, sat, 0.6);
  } else {
    const baseA = hexToRgb(accent);
    const baseB = hexToRgb(secondary);
    const [hA, sA, lA] = rgbToHslTuple(baseA[0], baseA[1], baseA[2]);
    const [hB, sB, lB] = rgbToHslTuple(baseB[0], baseB[1], baseB[2]);
    rgbA = hslToRgbTuple(
      hA + colorShift * 0.55,
      clamp01(sA * Math.min(1.35, strength)),
      clamp01(lA)
    );
    rgbB = hslToRgbTuple(
      hB + colorShift * 0.55,
      clamp01(sB * Math.min(1.35, strength)),
      clamp01(lB)
    );
  }

  return {
    rgbA,
    rgbB,
    hexA: rgbToHexStr(rgbA[0], rgbA[1], rgbA[2]),
    hexB: rgbToHexStr(rgbB[0], rgbB[1], rgbB[2]),
  };
}

function rgba(rgb: [number, number, number], alpha: number): string {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp01(alpha).toFixed(3)})`;
}

function drawCoverBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  coverImage: HTMLImageElement | null | undefined,
  alpha: number,
  blurPx = 0
): boolean {
  if (!coverImage || !coverImage.complete || coverImage.naturalWidth <= 0) return false;
  try {
    const imgRatio = coverImage.naturalWidth / coverImage.naturalHeight;
    const canvasRatio = w / h;
    let dw = w;
    let dh = h;
    let dx = 0;
    let dy = 0;
    if (imgRatio > canvasRatio) {
      dh = h;
      dw = h * imgRatio;
      dx = (w - dw) / 2;
    } else {
      dw = w;
      dh = w / imgRatio;
      dy = (h - dh) / 2;
    }
    ctx.save();
    ctx.globalAlpha = clamp01(alpha);
    if (blurPx > 0 && 'filter' in ctx) {
      ctx.filter = `blur(${blurPx}px) saturate(1.35)`;
    }
    const pad = blurPx * 1.4;
    ctx.drawImage(coverImage, dx - pad, dy - pad, dw + pad * 2, dh + pad * 2);
    ctx.restore();
    return true;
  } catch {
    return false;
  }
}

function getSpectrumBin(spec: number[], idx: number, fallbackTime: number): number {
  if (spec.length > 0) {
    const v = spec[Math.min(spec.length - 1, Math.max(0, idx))];
    if (Number.isFinite(v) && v > 0) return v;
  }
  return 0.16 + 0.18 * Math.abs(Math.sin(fallbackTime * 1.7 + idx * 0.42));
}

export function renderCinemaLookFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  lookId: CinemaLookId,
  state: CinemaLookRenderState
): void {
  const { timeSec, bass, spectrum, adjust, coverImage, isThumb } = state;
  const speedMul = Math.max(0.1, adjust.speed / 100);
  const t = timeSec * speedMul;
  const bright = Math.max(0.2, Math.min(1.6, adjust.brightness / 100));
  const patScale = Math.max(0.35, Math.min(2.0, adjust.patternSize / 100));
  const motionGain = adjust.movesWithMusic / 100;
  const beat = (adjust.bassBeats ? bass : bass * 0.25) * (0.4 + motionGain * 0.95);
  const colorMul = Math.max(0.15, Math.min(1.5, adjust.colorStrength / 100));

  const pal = resolveCinemaPalette(adjust, state.accent, state.secondary, t);
  const aRgb = pal.rgbA;
  const bRgb = pal.rgbB;

  const cx = w * 0.5;
  const cy = h * 0.5;
  const minDim = Math.min(w, h);

  // Base dark gradient canvas clear
  ctx.save();
  ctx.clearRect(0, 0, w, h);
  const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
  bgGrad.addColorStop(0, '#070811');
  bgGrad.addColorStop(1, '#040409');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  switch (lookId) {
    case 'calm': {
      for (let i = 0; i < 3; i++) {
        const px = w * (0.25 + i * 0.25) + Math.sin(t * 0.35 + i * 2) * w * 0.08;
        const py = h * (0.35 + (i % 2) * 0.3) + Math.cos(t * 0.28 + i) * h * 0.08;
        const rad = minDim * (0.42 + beat * 0.14) * patScale;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, rgba(i % 2 === 0 ? aRgb : bRgb, 0.32 * bright * colorMul));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      break;
    }

    case 'aurora': {
      ctx.globalCompositeOperation = 'screen';
      // Soft volumetric light-ray curtains rising behind the aurora ribbons
      const rayCount = isThumb ? 3 : 6;
      for (let r = 0; r < rayCount; r++) {
        const rx = w * ((r + 0.5) / rayCount) + Math.sin(t * 0.32 + r * 1.3) * w * 0.08;
        const rayW = w * (0.14 + (r % 2) * 0.05) * patScale;
        const rayGrad = ctx.createLinearGradient(rx, 0, rx + Math.sin(t * 0.25 + r) * rayW * 0.4, h * 0.88);
        rayGrad.addColorStop(0, rgba(r % 2 === 0 ? aRgb : bRgb, (0.22 + beat * 0.14) * bright * colorMul));
        rayGrad.addColorStop(0.55, rgba(r % 2 === 0 ? bRgb : aRgb, 0.08 * bright * colorMul));
        rayGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(rx - rayW * 0.35, 0);
        ctx.lineTo(rx + rayW * 0.35, 0);
        ctx.lineTo(rx + rayW * 0.95, h);
        ctx.lineTo(rx - rayW * 0.95, h);
        ctx.closePath();
        ctx.fill();
      }
      for (let band = 0; band < 4; band++) {
        const baseY = h * (0.2 + band * 0.17);
        const amp = (24 + beat * 55) * patScale * (isThumb ? 0.32 : 1);
        ctx.beginPath();
        ctx.moveTo(0, h);
        const step = Math.max(8, Math.floor(w / 48));
        for (let x = 0; x <= w + step; x += step) {
          const y =
            baseY +
            Math.sin(x * 0.0055 * (1 / patScale) + t * (0.65 + band * 0.12) + band * 1.4) * amp +
            Math.cos(x * 0.003 - t * 0.4 + band) * amp * 0.55;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, baseY - amp, 0, h);
        grad.addColorStop(0, rgba(band % 2 === 0 ? aRgb : bRgb, 0.38 * bright * colorMul));
        grad.addColorStop(0.5, rgba(band % 2 === 0 ? bRgb : aRgb, 0.15 * bright * colorMul));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fill();
      }
      break;
    }

    case 'vinyl': {
      const rOuter = minDim * 0.42 * Math.min(1.25, patScale);
      const spin = t * 0.75;
      const glow = ctx.createRadialGradient(cx, cy, rOuter * 0.2, cx, cy, rOuter * 1.35);
      glow.addColorStop(0, rgba(aRgb, (0.35 + beat * 0.3) * bright));
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(spin);

      // Grooves
      const rings = isThumb ? 10 : 24;
      for (let i = rings; i >= 4; i--) {
        const rr = (rOuter * i) / rings;
        ctx.beginPath();
        ctx.arc(0, 0, rr, 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? '#11131a' : '#181b26';
        ctx.fill();
        ctx.strokeStyle =
          i % 4 === 0 ? rgba(aRgb, 0.22 * bright) : 'rgba(255,255,255,0.06)';
        ctx.lineWidth = isThumb ? 0.8 : 1.2;
        ctx.stroke();
      }

      // Specular sweep
      const sweep = ctx.createLinearGradient(-rOuter, -rOuter, rOuter, rOuter);
      sweep.addColorStop(0, 'rgba(255,255,255,0)');
      sweep.addColorStop(0.5, 'rgba(255,255,255,0.16)');
      sweep.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sweep;
      ctx.beginPath();
      ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
      ctx.fill();

      // Label
      const labelR = rOuter * 0.34;
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, labelR, 0, Math.PI * 2);
      ctx.clip();
      if (coverImage && coverImage.complete && coverImage.naturalWidth > 0) {
        try {
          ctx.drawImage(coverImage, -labelR, -labelR, labelR * 2, labelR * 2);
        } catch {
          ctx.fillStyle = pal.hexA;
          ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
        }
      } else {
        const lg = ctx.createLinearGradient(-labelR, -labelR, labelR, labelR);
        lg.addColorStop(0, pal.hexA);
        lg.addColorStop(1, pal.hexB);
        ctx.fillStyle = lg;
        ctx.fillRect(-labelR, -labelR, labelR * 2, labelR * 2);
      }
      ctx.restore();

      ctx.beginPath();
      ctx.arc(0, 0, labelR * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#06070d';
      ctx.fill();
      ctx.restore();
      break;
    }

    case 'halo': {
      const baseR = minDim * (0.28 + beat * 0.08) * patScale;
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 4; i++) {
        const rad = baseR + i * (isThumb ? 5 : 14);
        const grad = ctx.createRadialGradient(cx, cy, rad * 0.65, cx, cy, rad * 1.4);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.55, rgba(i % 2 === 0 ? aRgb : bRgb, (0.38 - i * 0.07) * bright * colorMul));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, rad * 1.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(i % 2 === 0 ? aRgb : bRgb, (0.75 - i * 0.15) * bright);
        ctx.lineWidth = (isThumb ? 2.5 : 5) + beat * 6;
        ctx.stroke();
      }
      break;
    }

    case 'black-hole': {
      const holeR = minDim * 0.16 * patScale;
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 5; i++) {
        const r = holeR * (1.2 + i * 0.48) + beat * (isThumb ? 4 : 18);
        const rot = t * (0.55 - i * 0.08) * (i % 2 === 0 ? 1 : -1);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.scale(1.28, 0.54);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(i % 2 === 0 ? aRgb : bRgb, (0.62 - i * 0.1) * bright * colorMul);
        ctx.lineWidth = (isThumb ? 2.5 : 8) + beat * 6;
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
      const core = ctx.createRadialGradient(cx, cy, holeR * 0.5, cx, cy, holeR * 1.5);
      core.addColorStop(0, '#000000');
      core.addColorStop(0.68, '#020206');
      core.addColorStop(0.82, rgba(aRgb, 0.55 * bright));
      core.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, holeR * 1.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'blurred-cover': {
      const drew = drawCoverBackdrop(
        ctx,
        w,
        h,
        coverImage,
        0.55 * bright,
        isThumb ? 12 : 42
      );
      if (!drew) {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, rgba(aRgb, 0.48 * bright));
        g.addColorStop(1, rgba(bRgb, 0.42 * bright));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      const pulse = ctx.createRadialGradient(cx, cy, 0, cx, cy, minDim * (0.65 + beat * 0.2));
      pulse.addColorStop(0, rgba(aRgb, (0.28 + beat * 0.22) * bright));
      pulse.addColorStop(1, 'rgba(6,7,14,0.55)');
      ctx.fillStyle = pulse;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case 'edge-light': {
      const edge = minDim * (0.18 + beat * 0.1) * patScale;
      const topG = ctx.createLinearGradient(0, 0, 0, edge);
      topG.addColorStop(0, rgba(aRgb, (0.75 + beat * 0.25) * bright));
      topG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, w, edge);

      const botG = ctx.createLinearGradient(0, h, 0, h - edge);
      botG.addColorStop(0, rgba(bRgb, (0.75 + beat * 0.25) * bright));
      botG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = botG;
      ctx.fillRect(0, h - edge, w, edge);

      const leftG = ctx.createLinearGradient(0, 0, edge, 0);
      leftG.addColorStop(0, rgba(aRgb, 0.52 * bright));
      leftG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = leftG;
      ctx.fillRect(0, 0, edge, h);

      const rightG = ctx.createLinearGradient(w, 0, w - edge, 0);
      rightG.addColorStop(0, rgba(bRgb, 0.52 * bright));
      rightG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rightG;
      ctx.fillRect(w - edge, 0, edge, h);
      break;
    }

    case 'light-ring': {
      const bins = isThumb ? 32 : 72;
      const rBase = minDim * 0.28 * patScale;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.beginPath();
      for (let i = 0; i <= bins; i++) {
        const idx = i % bins;
        const ang = (idx / bins) * Math.PI * 2 + t * 0.25;
        const amp = getSpectrumBin(spectrum, idx % 32, t) * (isThumb ? 12 : 48) * (0.45 + motionGain);
        const rr = rBase + amp + beat * (isThumb ? 5 : 18);
        const px = Math.cos(ang) * rr;
        const py = Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      const grad = ctx.createLinearGradient(-rBase, -rBase, rBase, rBase);
      grad.addColorStop(0, pal.hexA);
      grad.addColorStop(1, pal.hexB);
      ctx.strokeStyle = grad;
      ctx.lineWidth = isThumb ? 2 : 3.5;
      ctx.shadowColor = pal.hexA;
      ctx.shadowBlur = isThumb ? 8 : 22;
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'hologram': {
      drawCoverBackdrop(ctx, w, h, coverImage, 0.28 * bright, isThumb ? 4 : 14);
      ctx.globalCompositeOperation = 'screen';
      const prism = ctx.createLinearGradient(0, 0, w, h);
      prism.addColorStop(0, rgba(aRgb, 0.45 * bright));
      prism.addColorStop(0.5, rgba([56, 232, 255], 0.35 * bright));
      prism.addColorStop(1, rgba(bRgb, 0.45 * bright));
      ctx.fillStyle = prism;
      ctx.fillRect(0, 0, w, h);

      const lineGap = isThumb ? 4 : 7;
      ctx.fillStyle = `rgba(255,255,255,${(0.08 + beat * 0.08).toFixed(3)})`;
      for (let y = (t * 40) % lineGap; y < h; y += lineGap) {
        ctx.fillRect(0, y, w, isThumb ? 1 : 1.5);
      }
      const scanY = ((t * 0.22) % 1) * h;
      const scanG = ctx.createLinearGradient(0, scanY - 24, 0, scanY + 24);
      scanG.addColorStop(0, 'rgba(0,0,0,0)');
      scanG.addColorStop(0.5, rgba([180, 245, 255], 0.45 * bright));
      scanG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = scanG;
      ctx.fillRect(0, scanY - 24, w, 48);
      break;
    }

    case 'lens-flare': {
      ctx.globalCompositeOperation = 'screen';
      const fx = cx + Math.sin(t * 0.45) * w * 0.22;
      const fy = cy + Math.cos(t * 0.33) * h * 0.12;
      const streakW = w * 0.85 * patScale;
      const streakH = (isThumb ? 10 : 32) + beat * 24;
      const sg = ctx.createLinearGradient(fx - streakW * 0.5, fy, fx + streakW * 0.5, fy);
      sg.addColorStop(0, 'rgba(0,0,0,0)');
      sg.addColorStop(0.5, rgba(aRgb, 0.78 * bright));
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(fx - streakW * 0.5, fy - streakH * 0.5, streakW, streakH);

      for (let i = 0; i < 6; i++) {
        const frac = (i - 2.5) * 0.32;
        const bx = cx + (cx - fx) * frac;
        const by = cy + (cy - fy) * frac;
        const br = minDim * (0.04 + (i % 3) * 0.03) * patScale;
        const bg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        bg.addColorStop(0, rgba(i % 2 === 0 ? bRgb : aRgb, 0.42 * bright));
        bg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'waves': {
      ctx.globalCompositeOperation = 'screen';
      for (let layer = 0; layer < 5; layer++) {
        ctx.beginPath();
        const y0 = h * (0.34 + layer * 0.1);
        const amp = (12 + beat * 36) * patScale * (isThumb ? 0.35 : 1);
        for (let x = 0; x <= w; x += Math.max(6, Math.floor(w / 60))) {
          const y =
            y0 +
            Math.sin(x * 0.011 + t * (1.2 + layer * 0.25) + layer) * amp +
            Math.cos(x * 0.006 - t * 0.8) * amp * 0.4;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = rgba(layer % 2 === 0 ? aRgb : bRgb, (0.65 - layer * 0.1) * bright);
        ctx.lineWidth = (isThumb ? 1.5 : 3) + (layer === 0 ? 1 : 0);
        ctx.stroke();
      }
      break;
    }

    case 'strings': {
      ctx.globalCompositeOperation = 'screen';
      const count = isThumb ? 6 : 12;
      for (let i = 0; i < count; i++) {
        const y = h * ((i + 1) / (count + 1));
        const specVal = getSpectrumBin(spectrum, i * 2, t);
        const vib = Math.sin(t * 9 + i * 1.7) * specVal * (isThumb ? 8 : 34) * (0.3 + motionGain);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.quadraticCurveTo(cx, y + vib, w, y);
        ctx.strokeStyle = rgba(i % 2 === 0 ? aRgb : bRgb, (0.35 + specVal * 0.6) * bright);
        ctx.lineWidth = isThumb ? 1 : 1.6;
        ctx.stroke();
      }
      break;
    }

    case 'silk': {
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        const yOff = h * (0.2 + i * 0.12);
        ctx.moveTo(0, yOff);
        ctx.bezierCurveTo(
          w * 0.33,
          yOff + Math.sin(t * 0.7 + i) * h * (0.22 + beat * 0.15),
          w * 0.66,
          yOff + Math.cos(t * 0.6 + i * 1.3) * h * (0.22 + beat * 0.15),
          w,
          yOff + Math.sin(t * 0.5 - i) * h * 0.12
        );
        ctx.strokeStyle = rgba(i % 2 === 0 ? aRgb : bRgb, 0.28 * bright * colorMul);
        ctx.lineWidth = (isThumb ? 10 : 42) * patScale;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      break;
    }

    case 'sound-wave': {
      const points = isThumb ? 40 : 96;
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const frac = i / points;
        const x = frac * w;
        const env = Math.sin(frac * Math.PI);
        const specV = getSpectrumBin(spectrum, Math.floor(frac * 32), t);
        const y =
          cy +
          Math.sin(frac * Math.PI * 8 + t * 5.2) *
            env *
            (h * 0.28) *
            (0.2 + specV * (0.5 + motionGain));
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, pal.hexA);
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(1, pal.hexB);
      ctx.strokeStyle = grad;
      ctx.lineWidth = isThumb ? 2 : 3.5;
      ctx.shadowColor = pal.hexA;
      ctx.shadowBlur = isThumb ? 6 : 16;
      ctx.stroke();
      break;
    }

    case 'rings-on-water': {
      const ringCount = isThumb ? 4 : 7;
      for (let i = 0; i < ringCount; i++) {
        const phase = (t * 0.36 + i / ringCount) % 1;
        const rad = phase * minDim * 0.62 * patScale + beat * (isThumb ? 3 : 12);
        const alpha = (1 - phase) * 0.65 * bright;
        ctx.beginPath();
        ctx.ellipse(cx, cy * 1.05, rad * 1.25, rad * 0.62, 0, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(i % 2 === 0 ? aRgb : bRgb, alpha);
        ctx.lineWidth = (isThumb ? 1.4 : 2.5) * (1 - phase * 0.5);
        ctx.stroke();
      }
      break;
    }

    case 'night-sea': {
      const moonY = h * 0.28;
      const moonR = minDim * 0.085 * patScale;
      const moonGlow = ctx.createRadialGradient(cx, moonY, moonR * 0.2, cx, moonY, moonR * 4);
      moonGlow.addColorStop(0, rgba([255, 255, 255], 0.85 * bright));
      moonGlow.addColorStop(0.35, rgba(bRgb, 0.32 * bright));
      moonGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = moonGlow;
      ctx.fillRect(0, 0, w, h);

      const horizon = h * 0.56;
      for (let row = 0; row < 5; row++) {
        const yBase = horizon + row * ((h - horizon) / 5);
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += Math.max(8, Math.floor(w / 48))) {
          const y =
            yBase +
            Math.sin(x * 0.014 + t * (1 + row * 0.2) + row) *
              (isThumb ? 3 : 10 + beat * 16);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = rgba(row % 2 === 0 ? aRgb : bRgb, (0.14 + row * 0.06) * bright);
        ctx.fill();
      }
      break;
    }

    case 'peaks': {
      const count = isThumb ? 18 : 44;
      const stepW = w / count;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i <= count; i++) {
        const dist = Math.abs(i - count / 2) / (count / 2);
        const v = getSpectrumBin(spectrum, Math.floor(dist * 28), t);
        const py = h - Math.max(8, v * h * 0.65 * patScale * (0.4 + motionGain));
        ctx.lineTo(i * stepW, py);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      const grad = ctx.createLinearGradient(0, h * 0.25, 0, h);
      grad.addColorStop(0, rgba(aRgb, 0.72 * bright));
      grad.addColorStop(1, rgba(bRgb, 0.14 * bright));
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = rgba([255, 255, 255], 0.45 * bright);
      ctx.lineWidth = isThumb ? 1 : 2;
      ctx.stroke();
      break;
    }

    case 'sound-bars': {
      const count = isThumb ? 16 : 42;
      const gap = isThumb ? 2 : 5;
      const bw = Math.max(2, (w - gap * (count + 1)) / count);
      const grad = ctx.createLinearGradient(0, h, 0, h * 0.2);
      grad.addColorStop(0, pal.hexA);
      grad.addColorStop(0.7, pal.hexB);
      grad.addColorStop(1, '#ffffff');
      ctx.fillStyle = grad;
      for (let i = 0; i < count; i++) {
        const dist = Math.abs(i - (count - 1) / 2) / ((count - 1) / 2);
        const v = getSpectrumBin(spectrum, Math.floor(dist * 30), t);
        const bh = Math.max(isThumb ? 4 : 8, v * h * 0.68 * patScale * (0.4 + motionGain));
        const bx = gap + i * (bw + gap);
        ctx.beginPath();
        ctx.roundRect(bx, h - bh, bw, bh, bw * 0.45);
        ctx.fill();
      }
      break;
    }

    case 'liquid-glass': {
      drawCoverBackdrop(ctx, w, h, coverImage, 0.22 * bright, isThumb ? 8 : 28);
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 5; i++) {
        const px = cx + Math.sin(t * 0.52 + i * 1.4) * w * 0.26;
        const py = cy + Math.cos(t * 0.44 + i * 1.9) * h * 0.24;
        const r = minDim * (0.18 + (i % 3) * 0.06 + beat * 0.08) * patScale;
        const g = ctx.createRadialGradient(px - r * 0.25, py - r * 0.25, r * 0.1, px, py, r);
        g.addColorStop(0, 'rgba(255,255,255,0.42)');
        g.addColorStop(0.45, rgba(i % 2 === 0 ? aRgb : bRgb, 0.34 * bright));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'cosmos': {
      const stars = isThumb ? 28 : 95;
      for (let i = 0; i < stars; i++) {
        const seedA = Math.sin(i * 12.9898) * 43758.5453;
        const seedB = Math.cos(i * 78.233) * 24634.6345;
        const fx = (seedA - Math.floor(seedA) + t * 0.02 * (1 + (i % 3))) % 1;
        const fy = seedB - Math.floor(seedB);
        const sx = fx * w;
        const sy = fy * h;
        const twinkle = 0.4 + 0.6 * Math.abs(Math.sin(t * 1.8 + i));
        const r = (isThumb ? 0.9 : 1.4) + (i % 3) * 0.65 * patScale;
        ctx.fillStyle =
          i % 5 === 0
            ? rgba(aRgb, twinkle * bright)
            : i % 7 === 0
              ? rgba(bRgb, twinkle * bright)
              : `rgba(255,255,255,${(twinkle * 0.85 * bright).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'galaxy': {
      ctx.globalCompositeOperation = 'screen';
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, minDim * 0.45 * patScale);
      core.addColorStop(0, rgba([255, 255, 255], 0.55 * bright));
      core.addColorStop(0.35, rgba(aRgb, 0.35 * bright));
      core.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = core;
      ctx.fillRect(0, 0, w, h);

      const dots = isThumb ? 48 : 140;
      for (let i = 0; i < dots; i++) {
        const arm = i % 3;
        const frac = i / dots;
        const angle = frac * 5.2 + (arm * Math.PI * 2) / 3 + t * 0.35;
        const rad = frac * minDim * 0.44 * patScale * (1 + beat * 0.14);
        const px = cx + Math.cos(angle) * rad;
        const py = cy + Math.sin(angle) * rad * 0.72;
        ctx.fillStyle = rgba(arm === 0 ? aRgb : bRgb, (1 - frac * 0.65) * 0.75 * bright);
        ctx.beginPath();
        ctx.arc(px, py, (isThumb ? 1.2 : 2.3) * (1 - frac * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'tunnel': {
      const rings = isThumb ? 7 : 14;
      for (let i = 0; i < rings; i++) {
        const depth = (i / rings + (t * 0.38) % 1) % 1;
        const size = depth * minDim * 0.95 * patScale + beat * (isThumb ? 4 : 14);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(depth * 0.8 + t * 0.2);
        ctx.strokeStyle = rgba(i % 2 === 0 ? aRgb : bRgb, depth * 0.82 * bright);
        ctx.lineWidth = (isThumb ? 1.2 : 2.4) + depth * 2;
        ctx.strokeRect(-size * 0.5, -size * 0.5, size, size);
        ctx.restore();
      }
      break;
    }

    case 'neon': {
      const horizonY = h * 0.48;
      const sunR = minDim * 0.2 * patScale * (1 + beat * 0.1);
      const sunG = ctx.createLinearGradient(cx, horizonY - sunR, cx, horizonY + sunR);
      sunG.addColorStop(0, pal.hexA);
      sunG.addColorStop(1, pal.hexB);
      ctx.fillStyle = sunG;
      ctx.beginPath();
      ctx.arc(cx, horizonY, sunR, Math.PI, 0);
      ctx.fill();

      ctx.strokeStyle = rgba(bRgb, 0.52 * bright);
      ctx.lineWidth = isThumb ? 0.9 : 1.4;
      const cols = isThumb ? 7 : 13;
      for (let i = -cols; i <= cols; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * (w * 0.03), horizonY);
        ctx.lineTo(cx + i * (w * 0.14), h);
        ctx.stroke();
      }
      const rows = isThumb ? 5 : 9;
      for (let r = 0; r < rows; r++) {
        const p = ((r / rows + t * 0.4) % 1);
        const y = horizonY + Math.pow(p, 1.8) * (h - horizonY);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      break;
    }

    case 'lava': {
      ctx.globalCompositeOperation = 'screen';
      const blobs = isThumb ? 5 : 8;
      for (let i = 0; i < blobs; i++) {
        const px = w * ((i + 0.5) / blobs) + Math.sin(t * 0.55 + i) * w * 0.06;
        const py = h * (0.5 + Math.sin(t * 0.42 + i * 1.6) * 0.34);
        const rad = minDim * (0.16 + (i % 3) * 0.05 + beat * 0.08) * patScale;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, rgba(i % 2 === 0 ? aRgb : bRgb, 0.72 * bright));
        g.addColorStop(0.6, rgba(bRgb, 0.28 * bright));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'fire': {
      ctx.globalCompositeOperation = 'screen';
      const tongues = isThumb ? 10 : 22;
      for (let i = 0; i < tongues; i++) {
        const fx = (w / tongues) * (i + 0.5);
        const fh =
          h * (0.35 + 0.32 * Math.abs(Math.sin(t * 2.2 + i * 1.3))) *
          (0.6 + beat * 0.65) *
          patScale;
        const fw = (w / tongues) * 1.5;
        const g = ctx.createRadialGradient(fx, h, 2, fx, h - fh * 0.4, fh);
        g.addColorStop(0, rgba([255, 235, 150], 0.65 * bright));
        g.addColorStop(0.45, rgba(aRgb, 0.46 * bright));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(fx, h - fh * 0.2, fw * 0.5, fh * 0.75, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'smoke': {
      for (let i = 0; i < 6; i++) {
        const px = w * (0.15 + i * 0.14) + Math.sin(t * 0.32 + i * 2.1) * w * 0.08;
        const py = h * (0.68 - ((t * 0.12 + i * 0.18) % 0.65));
        const rad = minDim * (0.28 + (i % 3) * 0.08) * patScale;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, rgba(i % 2 === 0 ? aRgb : bRgb, 0.22 * bright));
        g.addColorStop(0.6, 'rgba(210, 215, 235, 0.09)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    case 'rain': {
      const drops = isThumb ? 22 : 75;
      ctx.lineCap = 'round';
      for (let i = 0; i < drops; i++) {
        const seedX = (Math.sin(i * 91.7) * 43758.5453) % 1;
        const sx = (Math.abs(seedX) * w + t * 48) % (w + 40) - 20;
        const sy = ((i * 37 + t * (220 + (i % 5) * 35)) % (h + 60)) - 40;
        const len = (isThumb ? 8 : 26) + (i % 4) * 6 * patScale;
        ctx.strokeStyle = rgba(i % 3 === 0 ? aRgb : bRgb, (0.35 + (i % 3) * 0.15) * bright);
        ctx.lineWidth = isThumb ? 1 : 1.5;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - len * 0.22, sy + len);
        ctx.stroke();
      }
      break;
    }

    case 'fireflies': {
      ctx.globalCompositeOperation = 'screen';
      const flies = isThumb ? 16 : 44;
      for (let i = 0; i < flies; i++) {
        const px =
          w * (0.1 + 0.8 * ((Math.sin(i * 17.3 + t * 0.28) + 1) * 0.5));
        const py =
          h * (0.1 + 0.8 * ((Math.cos(i * 23.1 + t * 0.24) + 1) * 0.5));
        const pulse = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.1 + i * 1.4));
        const rad = (isThumb ? 5 : 16) * (0.6 + pulse * 0.6 + beat * 0.5) * patScale;
        const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
        g.addColorStop(0, rgba([255, 255, 220], pulse * 0.9 * bright));
        g.addColorStop(0.35, rgba(i % 2 === 0 ? aRgb : bRgb, pulse * 0.55 * bright));
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
  }

  ctx.restore();
}
