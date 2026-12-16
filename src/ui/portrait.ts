import * as THREE from 'three';
import type { ModelName } from '../game/assets';
import { AnimatedCharacter } from '../game/character';

// 圖鑑用的角色小圖：畫一次存成圖片，之後直接用。
let renderer: THREE.WebGLRenderer | null = null;
const cache = new Map<string, string>();

export function portrait(model: ModelName, height = 1.75, pose = 'Idle'): string {
  const key = `${model}:${pose}`;
  const hit = cache.get(key);
  if (hit) return hit;
  try {
    const W = 160;
    const H = 200;
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff1dc, 0x3a3328, 1.7));
    const sun = new THREE.DirectionalLight(0xffe2b8, 2.2);
    sun.position.set(2, 4, 3);
    scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 50);
    cam.position.set(0, 1.0, 4.1);
    cam.lookAt(0, 0.9, 0);
    const c = new AnimatedCharacter(model, height);
    c.group.rotation.y = 0.45;
    c.play(c.has(pose) ? pose : 'Idle', 0);
    c.update(0.6);
    scene.add(c.group);
    renderer.render(scene, cam);
    const url = renderer.domElement.toDataURL('image/png');
    c.dispose();
    cache.set(key, url);
    return url;
  } catch {
    return '';
  }
}
