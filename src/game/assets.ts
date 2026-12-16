import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// 載入 CC0 模型（Quaternius Zombie Apocalypse Kit）
export const CHARACTER_MODELS = ['survivor', 'hero_sam', 'hero_matt', 'hero_shaun', 'zombie_basic', 'zombie_chubby', 'zombie_ribcage', 'zombie_arm'] as const;
export const PROP_MODELS = [
  'barrel', 'blood_1', 'blood_2', 'car_pickup', 'car_pickup_armored', 'car_sports', 'car_truck', 'chest', 'cinderblock',
  'container_green', 'container_red', 'couch', 'firehydrant', 'pallet', 'pallet_broken', 'pipes', 'plasticbarrier',
  'streetlights', 'townsign', 'trafficbarrier_1', 'trafficbarrier_2', 'trafficcone_1', 'trashbag_1', 'trashbag_2',
  'watertower', 'wheels_stack',
] as const;
export type ModelName = (typeof CHARACTER_MODELS)[number] | (typeof PROP_MODELS)[number];

const loaded = new Map<string, GLTF>();

export async function loadAll(onProgress: (done: number, total: number) => void): Promise<void> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const names = [...CHARACTER_MODELS, ...PROP_MODELS];
  let done = 0;
  onProgress(0, names.length);
  await Promise.all(
    names.map(async (n) => {
      const gltf = await loader.loadAsync(`${import.meta.env.BASE_URL}models/${n}.glb`);
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat && mat.map) {
            mat.map.magFilter = THREE.NearestFilter;
            mat.map.minFilter = THREE.NearestFilter;
            mat.map.generateMipmaps = false;
          }
          if (mat) mat.roughness = 0.85;
        }
      });
      loaded.set(n, gltf);
      done++;
      onProgress(done, names.length);
    }),
  );
}

export function getGltf(name: ModelName): GLTF {
  const g = loaded.get(name);
  if (!g) throw new Error(`model not loaded: ${name}`);
  return g;
}

/** 道具：直接 clone（共用幾何和材質）*/
export function cloneProp(name: ModelName): THREE.Object3D {
  return getGltf(name).scene.clone(true);
}

/** 角色：要連骨架一起 clone */
export function cloneCharacter(name: ModelName): { root: THREE.Object3D; clips: THREE.AnimationClip[] } {
  const g = getGltf(name);
  return { root: skeletonClone(g.scene), clips: g.animations };
}
