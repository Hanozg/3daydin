import * as THREE from 'three';
import { AvatarConfig, HeldTreatType } from '../types/game';
import { avatarConfigToAppearance, createSculptedHumanRig } from './sculptedHumans';

export function createTreatPropMesh(treat: HeldTreatType): THREE.Group {
  const g = new THREE.Group();
  if (treat === 'none') return g;

  if (treat === 'icecream') {
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xd99b56, roughness: 0.78 });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.24, 10), coneMat);
    cone.rotation.x = Math.PI;
    cone.position.y = 0.08;
    const scoop1 = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xf7efe1, roughness: 0.48 })
    );
    scoop1.position.set(0, 0.22, 0);
    const scoop2 = new THREE.Mesh(
      new THREE.SphereGeometry(0.068, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xe87b88, roughness: 0.45 })
    );
    scoop2.position.set(0.015, 0.31, 0);
    g.add(cone, scoop1, scoop2);
  } else if (treat === 'coffee') {
    const saucer = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.09, 0.025, 12),
      new THREE.MeshStandardMaterial({ color: 0xf5efe6, roughness: 0.35 })
    );
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.052, 0.095, 12),
      new THREE.MeshStandardMaterial({ color: 0xd9614a, roughness: 0.38 })
    );
    cup.position.y = 0.055;
    const foam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.058, 0.01, 12),
      new THREE.MeshStandardMaterial({ color: 0x5c361e, roughness: 0.55 })
    );
    foam.position.y = 0.1;
    g.add(saucer, cup, foam);
  } else if (treat === 'simit') {
    const simit = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.036, 8, 16),
      new THREE.MeshStandardMaterial({ color: 0xd89342, roughness: 0.72 })
    );
    simit.position.y = 0.11;
    simit.rotation.y = Math.PI / 4;
    g.add(simit);
  } else if (treat === 'kumpir') {
    const foil = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xcfd6dc, metalness: 0.65, roughness: 0.32 })
    );
    foil.scale.set(1.25, 0.8, 1.0);
    foil.position.y = 0.07;
    const filling = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xf0be4a, roughness: 0.55 })
    );
    filling.position.y = 0.13;
    g.add(foil, filling);
  } else if (treat === 'keskek') {
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.085, 0.085, 12),
      new THREE.MeshStandardMaterial({ color: 0xb85a38, roughness: 0.65 })
    );
    bowl.position.y = 0.04;
    const porridge = new THREE.Mesh(
      new THREE.CylinderGeometry(0.115, 0.115, 0.02, 12),
      new THREE.MeshStandardMaterial({ color: 0xede0c4, roughness: 0.6 })
    );
    porridge.position.y = 0.08;
    const butter = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0xc9422b, roughness: 0.45 })
    );
    butter.scale.set(1.3, 0.45, 1.3);
    butter.position.y = 0.095;
    g.add(bowl, porridge, butter);
  }

  return g;
}

function disposeGroupContents(root: THREE.Object3D): void {
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => mats.add(m));
      } else if (mesh.material) {
        mats.add(mesh.material);
      }
    }
  });
  mats.forEach((m) => m.dispose());
}

export interface CityAvatarRig {
  root: THREE.Group;
  setTreat: (treat: HeldTreatType) => void;
  applyConfig: (cfg: AvatarConfig) => void;
  updateWalk: (speed: number, dt: number, elapsed: number) => void;
  updateZeybek: (dt: number, elapsed: number, danceTime: number) => void;
  dispose: () => void;
}

/**
 * Player walking avatar sculpted in Sparrow Sim storybook style.
 */
export function createCityAvatarRig(
  initial: AvatarConfig,
  contactShadowTex?: THREE.Texture
): CityAvatarRig {
  const rig = createSculptedHumanRig(avatarConfigToAppearance(initial), {
    forwardIsNegZ: true,
    contactShadowTex,
    castShadow: 'full',
  });

  const applyConfig = (cfg: AvatarConfig) => {
    rig.applyAppearance(avatarConfigToAppearance(cfg));
  };

  let currentTreat: HeldTreatType = 'none';
  let currentTreatMesh: THREE.Group | null = null;

  const setTreat = (treat: HeldTreatType) => {
    if (treat === currentTreat) return;
    currentTreat = treat;
    if (currentTreatMesh) {
      rig.rightHandMount.remove(currentTreatMesh);
      disposeGroupContents(currentTreatMesh);
      currentTreatMesh = null;
    }
    if (treat !== 'none') {
      currentTreatMesh = createTreatPropMesh(treat);
      currentTreatMesh.scale.setScalar(0.88);
      rig.rightHandMount.add(currentTreatMesh);
    }
  };

  return {
    root: rig.root,
    setTreat,
    applyConfig,
    updateWalk: (speed: number, dt: number, elapsed: number) =>
      rig.updateWalk(speed, dt, elapsed, currentTreat !== 'none'),
    updateZeybek: (dt: number, elapsed: number, danceTime: number) =>
      rig.updateZeybek(dt, elapsed, danceTime, 0),
    dispose: () => {
      if (currentTreatMesh) {
        disposeGroupContents(currentTreatMesh);
        currentTreatMesh = null;
      }
    },
  };
}
