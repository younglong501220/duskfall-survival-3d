import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { AnimatedCharacter } from '../game/character';
import { cleanName, DEFAULT_HERO, HEROES, heroOf, type HeroId } from '../game/heroes';
import { baseColors, cleanLook, COLOR_SLOTS, defaultHat, HATS, hatColor, hatOptions, randomLook, SLOT_LABEL, SWATCHES, type HatId, type Look, type Slot } from '../game/look';

const LAST_KEY = 'duskfall-3d:last-hero';
const LOOKS_KEY = 'duskfall-3d:looks';

function readLooks(): Partial<Record<HeroId, Look>> {
  try {
    const d = JSON.parse(localStorage.getItem(LOOKS_KEY) || '{}') as Record<string, unknown>;
    const out: Partial<Record<HeroId, Look>> = {};
    for (const h of HEROES) {
      const l = cleanLook(d[h.id]);
      if (l) out[h.id] = l;
    }
    return out;
  } catch {
    return {};
  }
}

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
/** 看頭部的時候鏡頭拉近 */
const HEAD_PARTS = new Set<Slot>(['hair', 'eyes', 'hat', 'skin']);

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
export function HeroSelect({ onStart, onBack }: { onStart: (id: HeroId, name: string, look?: Look) => void; onBack: () => void }) {
  const last = useRef(readLast());
  const [id, setId] = useState<HeroId>(last.current?.id ?? DEFAULT_HERO);
  const [names, setNames] = useState<Partial<Record<HeroId, string>>>(() => (last.current?.name ? { [last.current.id]: last.current.name } : {}));
  const hero = heroOf(id);
  const typed = names[id];
  const name = typed ?? hero.name;
  const [looks, setLooks] = useState<Partial<Record<HeroId, Look>>>(readLooks);
  const looksRef = useRef(looks);
  const [dressing, setDressing] = useState(false);
  const [part, setPart] = useState<Slot>('hair');
  const look = looks[id] ?? {};
  const hat: HatId = look.hat ?? defaultHat(hero.body);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<{ scene: THREE.Scene; char: AnimatedCharacter | null; close: boolean } | null>(null);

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
    view.current = { scene, char: null, close: false };
    const camAt = new THREE.Vector3(0, 1.0, 3.7);
    const lookAt = new THREE.Vector3(0, 0.88, 0);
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
      // 打扮頭部時鏡頭靠近一點
      const close = view.current?.close;
      // 畫面窄（手機橫放時預覽是直長條）就站遠一點，免得臉被切掉
      const far = close ? 1.9 / Math.min(1, Math.max(0.45, cam.aspect * 1.25)) : 3.7;
      camAt.lerp(close ? new THREE.Vector3(0, 1.48, far) : new THREE.Vector3(0, 1.0, 3.7), Math.min(1, dt * 5));
      lookAt.lerp(close ? new THREE.Vector3(0, 1.4, 0) : new THREE.Vector3(0, 0.88, 0), Math.min(1, dt * 5));
      cam.position.copy(camAt);
      cam.lookAt(lookAt);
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
    const c = new AnimatedCharacter(h.model, h.height, { body: h.body, look: looksRef.current[h.id], colors: h.colors });
    c.group.rotation.y = rot;
    c.play('Idle', 0);
    v.scene.add(c.group);
    v.char = c;
  }, [id]);

  // 打扮有變：直接改在預覽的角色身上，順便記下來
  useEffect(() => {
    looksRef.current = looks;
    view.current?.char?.setLook(looks[id] ?? {}, heroOf(id).colors);
    try {
      localStorage.setItem(LOOKS_KEY, JSON.stringify(looks));
    } catch {
      /* 沒辦法記就算了 */
    }
  }, [looks, id]);

  useEffect(() => {
    if (view.current) view.current.close = dressing && HEAD_PARTS.has(part);
  }, [dressing, part]);

  const setLook = (next: Look) => setLooks((m) => ({ ...m, [id]: cleanLook(next) ?? {} }));
  const setColor = (slot: Slot, c: number | undefined) => {
    const cc = { ...(look.c ?? {}) };
    if (c === undefined) delete cc[slot];
    else cc[slot] = c;
    setLook({ ...look, c: cc });
  };
  const current = (slot: Slot): number => {
    if (slot === 'hat') return hatColor(hero.body, hat, look);
    return look.c?.[slot] ?? hero.colors?.[slot] ?? baseColors(hero.body)[slot];
  };
  const original = (slot: Slot): number => (slot === 'hat' ? hatColor(hero.body, hat, {}) : (hero.colors?.[slot] ?? baseColors(hero.body)[slot]));

  const start = () => {
    const n = cleanName(name, hero);
    try {
      localStorage.setItem(LAST_KEY, JSON.stringify({ id, name: typed ? n : '' }));
    } catch {
      /* 沒辦法記就算了 */
    }
    onStart(id, n, cleanLook(looks[id]));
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
    <div data-testid="hero-select" className="panel mt-6 flex max-h-[96dvh] w-[min(92vw,26rem)] flex-col overflow-y-auto rounded-2xl p-4 text-left short:mt-0 short:w-[min(94vw,40rem)] short:flex-row short:gap-4 short:p-3">
      <div className="relative short:w-44 short:shrink-0">
        <canvas ref={canvas} className="h-48 w-full short:h-full max-h-[30vh] short:max-h-none" />
        <div data-testid="hero-blurb" className="mt-1 text-center text-[11px] text-white/65 short:hidden">{hero.blurb}</div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="text-center text-base font-black text-[#f1e6cc] short:text-sm">{dressing ? `幫「${cleanName(name, hero)}」打扮` : '選你的主角'}</div>
        {!dressing && <div className="hidden text-center text-[11px] text-white/65 short:block">{hero.blurb}</div>}
        {dressing ? (
          <div data-testid="dress-panel" className="flex flex-col gap-2 short:gap-1.5">
            <div className="text-[11px] font-bold text-[#c9b48a] short:hidden">頭飾</div>
            <div className="flex flex-wrap gap-1.5">
              {hatOptions(hero.body).map((hid) => {
                const info = HATS.find((x) => x.id === hid)!;
                return (
                  <button
                    key={hid}
                    data-testid={`hat-${hid}`}
                    onClick={() => setLook({ ...look, hat: hid })}
                    className={`rounded-lg px-2 py-1 text-xs font-bold ${hid === hat ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10 text-[#f1e6cc]'}`}
                  >
                    {info.icon} {hid === 'builtin' ? (hero.body === 'Sam' ? '原本的毛帽' : '原本的鴨舌帽') : info.label}
                  </button>
                );
              })}
            </div>
            <div className="text-[11px] font-bold text-[#c9b48a] short:hidden">換顏色</div>
            <div className="flex flex-wrap gap-1.5">
              {COLOR_SLOTS.filter((sl) => sl !== 'hat' || hat !== 'none').map((sl) => (
                <button
                  key={sl}
                  data-testid={`part-${sl}`}
                  onClick={() => setPart(sl)}
                  className={`flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${sl === part ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10 text-[#f1e6cc]'}`}
                >
                  <span className="inline-block h-3 w-3 rounded-full ring-1 ring-black/40" style={{ background: hex(current(sl)) }} />
                  {SLOT_LABEL[sl]}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5" data-testid="swatches">
              <button
                data-testid="swatch-orig"
                title="原本的顏色"
                onClick={() => setColor(part, undefined)}
                className="h-7 rounded-md bg-white/10 px-2 text-[11px] font-bold text-[#f1e6cc] ring-1 ring-white/20"
              >
                <span className="mr-1 inline-block h-3 w-3 rounded-full align-[-2px] ring-1 ring-black/40" style={{ background: hex(original(part)) }} />
                原本
              </button>
              {SWATCHES[part].map((c) => (
                <button
                  key={c}
                  data-testid={`swatch-${c.toString(16).padStart(6, '0')}`}
                  title={hex(c)}
                  onClick={() => setColor(part, c)}
                  className={`h-7 w-7 short:h-6 short:w-6 rounded-md ${current(part) === c ? 'ring-2 ring-[#f1e6cc]' : 'ring-1 ring-black/40'}`}
                  style={{ background: hex(c) }}
                />
              ))}
            </div>
            <div className="flex gap-2">
              <button data-testid="dress-random" className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-bold" onClick={() => setLook(randomLook(hero.body))}>
                🎲 隨機打扮
              </button>
              <button data-testid="dress-reset" className="flex-1 rounded-xl bg-white/10 py-2 text-xs font-bold" onClick={() => setLook({})}>
                ↺ 恢復原樣
              </button>
              <button data-testid="dress-done" className="flex-1 rounded-xl bg-[#6e8f4e] py-2 text-xs font-black text-[#0f140b]" onClick={() => setDressing(false)}>
                ✓ 好了
              </button>
            </div>
          </div>
        ) : (
          <>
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
            <button data-testid="dress-btn" className="rounded-xl bg-white/10 py-2 text-sm font-bold text-[#f1e6cc]" onClick={() => setDressing(true)}>
              🎨 打扮（衣服、褲子、鞋子、頭髮、膚色、眼睛、頭飾）
            </button>
          </>
        )}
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
