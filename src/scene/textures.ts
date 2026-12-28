import * as THREE from 'three';
// Small drawn textures. `size` is how many metres one tile covers, so patterns stay true to scale.
function make(px: number, size: number, draw: (g: CanvasRenderingContext2D, px: number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  draw(c.getContext('2d')!, px);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / size, 1 / size);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const speckle = (g: CanvasRenderingContext2D, px: number, n: number, a: number) => {
  for (let i = 0; i < n; i++) {
    g.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '0,0,0'},${rnd() * a})`;
    g.fillRect(rnd() * px, rnd() * px, 1 + rnd() * 3, 1 + rnd() * 3);
  }
};
const cache: Record<string, THREE.Texture> = {};
const lazy = (k: string, f: () => THREE.Texture) => () => (cache[k] ??= f());

export const textures = {
  lap: lazy('lap', () =>
    make(256, 0.5, (g, p) => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, p, p);
      for (let i = 0; i < 4; i++) {
        const y = (i * p) / 4;
        const gr = g.createLinearGradient(0, y, 0, y + p / 4);
        gr.addColorStop(0, '#fff');
        gr.addColorStop(0.86, '#e9e9e9');
        gr.addColorStop(0.9, '#8f8f8f');
        gr.addColorStop(1, '#c8c8c8');
        g.fillStyle = gr;
        g.fillRect(0, y, p, p / 4);
      }
    }),
  ),
  brick: lazy('brick', () =>
    make(512, 0.92, (g, p) => {
      g.fillStyle = '#8d8782';
      g.fillRect(0, 0, p, p);
      const rows = 12,
        h = p / rows,
        w = p / 4;
      for (let r = 0; r < rows; r++)
        for (let c = -1; c < 4; c++) {
          const v = 222 + rnd() * 30;
          g.fillStyle = `rgb(${v},${v - 6},${v - 10})`;
          g.fillRect(c * w + ((r % 2) * w) / 2 + 2, r * h + 2, w - 4, h - 4);
          if (c === -1 && r % 2) g.fillRect(p - w / 2 + 2, r * h + 2, w - 4, h - 4);
        }
      speckle(g, p, 2500, 0.1);
    }),
  ),
  board: lazy('board', () =>
    make(256, 0.8, (g, p) => {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, p, p);
      for (let i = 0; i < 2; i++) {
        const x = (i * p) / 2;
        g.fillStyle = '#9a9a9a';
        g.fillRect(x, 0, 3, p);
        g.fillStyle = '#d5d5d5';
        g.fillRect(x + 3, 0, 12, p);
        g.fillStyle = '#a5a5a5';
        g.fillRect(x + 15, 0, 3, p);
      }
    }),
  ),
  stucco: lazy('stucco', () =>
    make(256, 1, (g, p) => {
      g.fillStyle = '#f4f4f4';
      g.fillRect(0, 0, p, p);
      speckle(g, p, 6000, 0.08);
    }),
  ),
  shingle: lazy('shingle', () =>
    make(512, 1.2, (g, p) => {
      g.fillStyle = '#ddd';
      g.fillRect(0, 0, p, p);
      const rows = 8,
        h = p / rows;
      for (let r = 0; r < rows; r++) {
        let x = 0;
        while (x < p) {
          const w = 30 + rnd() * 40,
            v = 175 + rnd() * 80;
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(x, r * h, w, h);
          x += w;
        }
        g.fillStyle = 'rgba(0,0,0,.4)';
        g.fillRect(0, r * h + h - 4, p, 4);
      }
      speckle(g, p, 9000, 0.2);
    }),
  ),
  grass: lazy('grass', () =>
    make(512, 5, (g, p) => {
      g.fillStyle = '#7f9a5c';
      g.fillRect(0, 0, p, p);
      for (let i = 0; i < 16000; i++) {
        const v = rnd();
        g.fillStyle = `rgba(${90 + v * 80},${120 + v * 70},${55 + v * 45},.35)`;
        g.fillRect(rnd() * p, rnd() * p, 1.5, 2 + rnd() * 4);
      }
    }),
  ),
  planks: lazy('planks', () =>
    make(512, 1.1, (g, p) => {
      for (let i = 0; i < 6; i++) {
        const v = rnd() * 26;
        g.fillStyle = `rgb(${196 + v},${164 + v},${126 + v})`;
        g.fillRect(0, (i * p) / 6, p, p / 6);
        for (let k = 0; k < 26; k++) {
          g.fillStyle = `rgba(90,60,30,${rnd() * 0.13})`;
          g.fillRect(rnd() * p * 0.6, (i * p) / 6 + (rnd() * p) / 6, p * (0.2 + rnd() * 0.5), 1.2);
        }
        g.fillStyle = 'rgba(60,40,20,.5)';
        g.fillRect(0, (i * p) / 6, p, 2);
        g.fillRect((i * 197) % p, (i * p) / 6, 2, p / 6);
      }
    }),
  ),
  tile: lazy('tile', () =>
    make(256, 0.6, (g, p) => {
      g.fillStyle = '#b9b6b0';
      g.fillRect(0, 0, p, p);
      g.fillStyle = '#e6e3dd';
      g.fillRect(3, 3, p - 6, p - 6);
      speckle(g, p, 900, 0.05);
    }),
  ),
  concrete: lazy('concrete', () =>
    make(256, 1.5, (g, p) => {
      g.fillStyle = '#bcbcb8';
      g.fillRect(0, 0, p, p);
      speckle(g, p, 5000, 0.07);
    }),
  ),
};
