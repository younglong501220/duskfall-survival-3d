import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AnimatedCharacter } from '../game/character';
import { cleanName, DEFAULT_HERO, HEROES, heroOf, type HeroId } from '../game/heroes';

const LAST_KEY = 'duskfall-3d:last-hero';

const RANDOM_NAMES: Record<'f' | 'm', string[]> = {
  f: ['小雨', '阿珍', '若晴', '芊芊', '林薇', '小螢', '阿月', '思妤'],
  m: ['阿哲', '大雄', '志明', '小飛', '阿凱', '承恩', '老王', '阿翔'],
};

function readLast(): { id: HeroId; name: string } | null {
  try {
    const d = JSON.parse(localStorage.getItem(LAST_KEY) || 'null');
    if (d && typeof d.id === 'string') return { id: heroOf(d.id).id, name: typeof d.name === 'string' ? d.name : '' };
  } catch {
    /* 沒有就算了 */
  }
  return null;
}

/** 開新遊戲前選主角：男女各 3 種外型，可以改名字 */
export function HeroSelect({ onStart, onBack }: { onStart: (id: HeroId, name: string) => void; onBack: () => void }) {
  const last = useRef(readLast());
  const [id, setId] = useState<HeroId>(last.current?.id ?? DEFAULT_HERO);
  const [names, setNames] = useState<Partial<Record<HeroId, string>>>(() => (last.current?.name ? { [last.current.id]: last.current.name } : {}));
  const hero = heroOf(id);
  const typed = names[id];
  const name = typed ?? hero.name;
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<{ scene: THREE.Scene; char: AnimatedCharacter | null } | null>(null);

  // 小預覽：自己一個 3D 畫面，角色慢慢轉
  useEffect(() => {
    const cv = canvas.current;
    if (!cv) return;
    const renderer = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff1dc, 0x3a3328, 1.6));
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    cam.position.set(0, 1.0, 3.7);
    cam.lookAt(0, 0.88, 0);
    view.current = { scene, char: null };
    let raf = 0;
    let last = performance.now();
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      if (w && h && (cv.width !== Math.round(w * renderer.getPixelRatio()) || cv.height !== Math.round(h * renderer.getPixelRatio()))) {
        renderer.setSize(w, h, false);
        cam.aspect = w / h;
        cam.updateProjectionMatrix();
      }
      const c = view.current?.char;
      if (c) {
        c.group.rotation.y += dt * 0.5;
        c.update(dt);
      }
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      view.current?.char?.dispose();
      view.current = null;
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const h = heroOf(id);
    const rot = v.char ? v.char.group.rotation.y : 0.4;
    if (v.char) {
      v.scene.remove(v.char.group);
      v.char.dispose();
    }
    const c = new AnimatedCharacter(h.model, h.height, h.recolor ? { key: h.id, pairs: h.recolor } : undefined);
    c.group.rotation.y = rot;
    c.play('Idle', 0);
    v.scene.add(c.group);
    v.char = c;
  }, [id]);

  const start = () => {
    const n = cleanName(name, hero);
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ id, name: typed ? n : '' }));
    } catch {
      /* 沒辦法記就算了 */
    }
    onStart(id, n);
  };

  const randomName = () => {
    const list = RANDOM_NAMES[hero.gender].filter((x) => x !== name);
    setNames((m) => ({ ...m, [id]: list[Math.floor(Math.random() * list.length)] }));
  };

  const row = (g: 'f' | 'm') => (
    <div className="grid grid-cols-3 gap-2">
      {HEROES.filter((h) => h.gender === g).map((h) => (
        <button
          key={h.id}
          data-testid={`hero-${h.id}`}
          onClick={() => setId(h.id)}
          className={`rounded-xl px-1 py-2 text-sm font-bold transition ${h.id === id ? 'bg-[#c9a35a] text-[#20180e] shadow-lg' : 'bg-white/10 text-[#f1e6cc] hover:bg-white/20'}`}
        >
          {names[h.id] ? cleanName(names[h.id], h) : h.name}
        </button>
      ))}
    </div>
  );

  return (
    <div data-testid="hero-select" className="panel mt-6 flex w-[min(92vw,26rem)] flex-col rounded-2xl p-4 text-left short:mt-0 short:w-[min(94vw,40rem)] short:flex-row short:gap-4 short:p-3">
      <div className="relative short:w-44 short:shrink-0">
        <canvas ref={canvas} className="h-48 w-full short:h-full max-h-[30vh] short:max-h-none" />
        <div data-testid="hero-blurb" className="mt-1 text-center text-[11px] text-white/65 short:hidden">{hero.blurb}</div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="text-center text-base font-black text-[#f1e6cc] short:text-sm">選你的主角</div>
        <div className="hidden text-center text-[11px] text-white/65 short:block">{hero.blurb}</div>
        <div className="text-[11px] font-bold text-[#c9b48a]">👩 女生</div>
        {row('f')}
        <div className="text-[11px] font-bold text-[#c9b48a]">👨 男生</div>
        {row('m')}
        <label className="mt-1 text-[11px] font-bold text-[#c9b48a]" htmlFor="hero-name-input">
          名字（可以自己取，最多 8 個字）
        </label>
        <div className="flex gap-2">
          <input
            id="hero-name-input"
            data-testid="hero-name-input"
            value={name}
            maxLength={12}
            onChange={(e) => setNames((m) => ({ ...m, [id]: e.target.value }))}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') start();
            }}
            placeholder={hero.name}
            className="min-w-0 flex-1 rounded-xl bg-black/40 px-3 py-2 text-base text-[#f1e6cc] outline-none ring-1 ring-white/15 focus:ring-[#c9a35a]"
          />
          <button data-testid="hero-random-name" title="換一個名字" className="rounded-xl bg-white/10 px-3 text-lg" onClick={randomName}>
            🎲
          </button>
        </div>
        <div className="mt-1 flex gap-2">
          <button className="rounded-xl bg-white/12 px-4 py-2.5 text-sm" onClick={onBack}>
            返回
          </button>
          <button data-testid="hero-start" className="flex-1 rounded-xl bg-[#c9a35a] py-2.5 font-black text-[#20180e]" onClick={start}>
            用「{cleanName(name, hero)}」開始
          </button>
        </div>
      </div>
    </div>
  );
}
