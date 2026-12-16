import * as THREE from 'three';
import { cloneCharacter, type ModelName } from './assets';
import { recolorTexture } from './heroes';

const WEAPON_NODES = ['Axe', 'Guitar', 'Knife', 'Pistol', 'Rifle', 'Shotgun', 'SMG', 'Spear', 'WoodenBat_Barbed', 'WoodenBat_Saw'];

/** 會動的角色：模型 + 動畫切換（淡入淡出）*/
export class AnimatedCharacter {
  readonly group = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current = '';
  readonly model: THREE.Object3D;
  private weapons = new Map<string, THREE.Object3D>();

  constructor(name: ModelName, height: number, recolor?: { key: string; pairs: [number, number][] }) {
    const { root, clips } = cloneCharacter(name);
    this.model = root;
    // 量出原始高度，統一縮放到指定身高
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    root.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) box.expandByObject(o);
    });
    if (box.isEmpty()) box.setFromObject(root);
    const h = Math.max(0.1, box.max.y - box.min.y);
    root.scale.setScalar(height / h);
    root.position.y = -box.min.y * (height / h);
    root.traverse((o) => {
      if (WEAPON_NODES.includes(o.name)) {
        this.weapons.set(o.name, o);
        o.visible = false;
      }
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) m.frustumCulled = false;
      // 換色：複製一份材質，貼圖換成改過顏色的版本
      if (recolor && recolor.pairs.length && (m as THREE.Mesh).isMesh) {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat && mat.map) {
          const nm = mat.clone();
          nm.map = recolorTexture(recolor.key, mat.map, recolor.pairs);
          m.material = nm;
        }
      }
    });
    this.group.add(root);
    this.mixer = new THREE.AnimationMixer(root);
    for (const c of clips) {
      const name = c.name.includes('|') ? c.name.split('|').pop()! : c.name;
      this.actions.set(name, this.mixer.clipAction(c));
    }
  }

  has(name: string) {
    return this.actions.has(name);
  }

  play(name: string, fade = 0.2, timeScale = 1) {
    const next = this.actions.get(name);
    if (!next) return;
    next.timeScale = timeScale;
    if (this.current === name) return;
    const prev = this.actions.get(this.current);
    // 倒下、受擊只播一次，停在最後一格
    const once = name === 'Death' || name === 'HitReact';
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev) prev.fadeOut(fade);
    this.current = name;
  }

  /** 不管現在在播什麼，重新播一次（攻擊、受擊）。回傳動畫長度（秒）*/
  playOnce(name: string, fade = 0.1, timeScale = 1): number {
    const next = this.actions.get(name);
    if (!next) return 0;
    const prev = this.actions.get(this.current);
    next.timeScale = timeScale;
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = true;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (prev && prev !== next) prev.fadeOut(fade);
    this.current = name;
    return next.getClip().duration / timeScale;
  }

  /** 換手上的武器 */
  showWeapon(name: string | null) {
    this.weapons.forEach((o, k) => (o.visible = k === name));
  }

  update(dt: number) {
    this.mixer.update(dt);
  }

  dispose() {
    this.mixer.stopAllAction();
  }
}
