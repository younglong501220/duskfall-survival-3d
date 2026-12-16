import * as THREE from 'three';
import { hashString, mulberry32 } from './rng';

// 程式畫出來的材質（延續暮色荒野手繪風）：地面、樹皮、木牆、磚牆、屋瓦、地板、柏油路……
type Painter = (ctx: CanvasRenderingContext2D, size: number, rnd: () => number) => void;

const cache = new Map<string, THREE.CanvasTexture>();

function make(name: string, size: number, paint: Painter, repeat = 1): THREE.CanvasTexture {
  const key = `${name}:${repeat}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  paint(ctx, size, mulberry32(hashString(name)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

function speckle(ctx: CanvasRenderingContext2D, size: number, rnd: () => number, colors: string[], count: number, rMin: number, rMax: number) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rnd() * colors.length)];
    ctx.beginPath();
    const r = rMin + rnd() * (rMax - rMin);
    ctx.ellipse(rnd() * size, rnd() * size, r, r * (0.5 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 荒野地面：枯草和泥土交錯，帶手繪裂紋 */
export function wildGroundTexture(repeat: number) {
  return make('wild-ground', 512, (ctx, s, rnd) => {
    ctx.fillStyle = '#3f4a2a';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rnd, ['#4a5530', '#38402a', '#514a2d', '#3a3424'], 70, 18, 60);
    ctx.strokeStyle = 'rgba(30, 24, 14, 0.55)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 160; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      const len = 8 + rnd() * 18;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 6, y - len);
      ctx.stroke();
    }
    speckle(ctx, s, rnd, ['#6b6a3c', '#5b6a36', '#7a6d44'], 240, 1.5, 3.5);
  }, repeat);
}

/** 小鎮草坪：比荒野亮一點，修剪過但長了雜草 */
export function lawnTexture(repeat: number) {
  return make('lawn', 512, (ctx, s, rnd) => {
    ctx.fillStyle = '#4f5d31';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rnd, ['#56653a', '#46532b', '#5e6a3c', '#4a4a2c'], 90, 14, 40);
    speckle(ctx, s, rnd, ['#6f7d45', '#3f4b25'], 500, 1, 2.5);
  }, repeat);
}

/** 泥土小徑 */
export function dirtTexture(repeat: number) {
  return make('dirt', 256, (ctx, s, rnd) => {
    ctx.fillStyle = '#5a4630';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rnd, ['#4d3b28', '#66503a', '#463523'], 60, 6, 22);
    speckle(ctx, s, rnd, ['#7a6650', '#2f2418'], 180, 1, 2.5);
  }, repeat);
}

/** 柏油路，有裂縫和補丁 */
export function asphaltTexture(repeat: number) {
  return make('asphalt', 512, (ctx, s, rnd) => {
    ctx.fillStyle = '#34363a';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rnd, ['#2e3034', '#3a3c40', '#303236'], 120, 8, 30);
    speckle(ctx, s, rnd, ['#4a4c50', '#222326'], 900, 0.6, 1.6);
    ctx.strokeStyle = 'rgba(18,18,20,0.8)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      let x = rnd() * s;
      let y = rnd() * s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (rnd() - 0.5) * 40;
        y += (rnd() - 0.5) * 40;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }, repeat);
}

export function sidewalkTexture(repeat: number) {
  return make('sidewalk', 256, (ctx, s, rnd) => {
    ctx.fillStyle = '#8a877e';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rnd, ['#827f76', '#918e85', '#7b786f'], 200, 1, 4);
    ctx.strokeStyle = '#5f5c55';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, s, s);
    ctx.beginPath();
    ctx.moveTo(s / 2, 0);
    ctx.lineTo(s / 2, s);
    ctx.stroke();
  }, repeat);
}

/** 木板外牆（橫向木條，油漆剝落） */
export function woodSidingTexture(tint: string) {
  return make(`siding-${tint}`, 256, (ctx, s, rnd) => {
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, s, s);
    const plank = s / 8;
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.05 + rnd() * 0.12})`;
      ctx.fillRect(0, i * plank, s, plank);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, i * plank + plank - 3, s, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, i * plank, s, 2);
    }
    speckle(ctx, s, rnd, ['rgba(60,45,30,0.5)', 'rgba(30,25,20,0.35)'], 40, 2, 9);
  });
}

/** 水泥磚牆 */
export function brickTexture(tint: string) {
  return make(`brick-${tint}`, 256, (ctx, s, rnd) => {
    ctx.fillStyle = '#4a4640';
    ctx.fillRect(0, 0, s, s);
    const bh = s / 8;
    const bw = s / 4;
    for (let r = 0; r < 8; r++) {
      const off = r % 2 === 0 ? 0 : bw / 2;
      for (let c = -1; c < 5; c++) {
        const shade = 0.85 + rnd() * 0.25;
        ctx.fillStyle = tint;
        ctx.globalAlpha = shade;
        ctx.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    ctx.globalAlpha = 1;
    speckle(ctx, s, rnd, ['rgba(20,20,20,0.35)', 'rgba(90,70,50,0.3)'], 50, 2, 10);
  });
}

/** 屋瓦 */
export function roofTexture(tint: string) {
  return make(`roof-${tint}`, 256, (ctx, s, rnd) => {
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, s, s);
    const rows = 8;
    const h = s / rows;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? h * 0.6 : 0;
      for (let c = -1; c < 7; c++) {
        ctx.fillStyle = `rgba(0,0,0,${0.08 + rnd() * 0.2})`;
        ctx.fillRect(c * h * 1.2 + off, r * h, h * 1.2 - 2, h - 2);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(0, r * h + h - 3, s, 3);
    }
    speckle(ctx, s, rnd, ['rgba(70,90,40,0.45)', 'rgba(20,20,20,0.4)'], 30, 3, 14);
  });
}

export function floorTexture(kind: 'wood' | 'tile' | 'carpet' | 'concrete') {
  return make(`floor-${kind}`, 256, (ctx, s, rnd) => {
    if (kind === 'wood') {
      ctx.fillStyle = '#6a4a2e';
      ctx.fillRect(0, 0, s, s);
      const w = s / 6;
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = `rgba(${40 + rnd() * 30},${25 + rnd() * 20},10,0.35)`;
        ctx.fillRect(i * w, 0, w - 2, s);
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(i * w + w - 2, 0, 2, s);
        const cut = rnd() * s;
        ctx.fillRect(i * w, cut, w, 2);
      }
    } else if (kind === 'tile') {
      ctx.fillStyle = '#b9b4a6';
      ctx.fillRect(0, 0, s, s);
      const t = s / 4;
      for (let x = 0; x < 4; x++)
        for (let y = 0; y < 4; y++) {
          ctx.fillStyle = (x + y) % 2 ? '#cfc9b9' : '#a9a393';
          ctx.fillRect(x * t + 1, y * t + 1, t - 2, t - 2);
        }
      speckle(ctx, s, rnd, ['rgba(60,50,30,0.25)'], 25, 2, 10);
    } else if (kind === 'carpet') {
      ctx.fillStyle = '#5a3a3e';
      ctx.fillRect(0, 0, s, s);
      speckle(ctx, s, rnd, ['#61424a', '#4d3034', '#6b4a4e'], 1200, 0.6, 1.6);
    } else {
      ctx.fillStyle = '#6d6b66';
      ctx.fillRect(0, 0, s, s);
      speckle(ctx, s, rnd, ['#646259', '#77746d', '#55534e'], 400, 1, 4);
    }
    speckle(ctx, s, rnd, ['rgba(20,15,10,0.35)'], 12, 4, 16);
  });
}

export function barkTexture() {
  return make('bark', 128, (ctx, s, rnd) => {
    ctx.fillStyle = '#3c2718';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#21140c';
    ctx.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const x = rnd() * s;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (rnd() - 0.5) * 12, s / 3, x + (rnd() - 0.5) * 12, (2 * s) / 3, x, s);
      ctx.stroke();
    }
  });
}

/** 松針：深色、邊緣鋸齒，暮色荒野的哥德風松樹 */
export function needleTexture() {
  return make('needles', 128, (ctx, s, rnd) => {
    ctx.fillStyle = '#1f3524';
    ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = '#2d4a31';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 260; i++) {
      const x = rnd() * s;
      const y = rnd() * s;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 8, y + 4 + rnd() * 6);
      ctx.stroke();
    }
    speckle(ctx, s, rnd, ['#14241a', '#3a5a3a'], 80, 1, 3);
  });
}

export function rockTexture() {
  return make('rock', 128, (ctx, s, rnd) => {
    ctx.fillStyle = '#6a6862';
    ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rnd, ['#5c5a55', '#7a7871', '#4f4d49', '#56604a'], 160, 1, 7);
  });
}
