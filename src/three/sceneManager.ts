import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { SectionDefinition } from '../config/productTypes';
import type { AssetRecord, SectionConfiguration } from '../types/configuration';
import { classifyFabric, type FabricPart, type Side } from './fabricClassifier';
import { SectionTextureManager } from './textureManager';
import { createLedStrips, createPanelGeometry, placePanel, type FrameMetrics } from './proceduralParts';

/** Which optional/procedural parts are visible – derived from product options by the product layer. */
export interface SceneVisibility {
  frame: 'solid' | 'ghost';
  led: boolean;
  /** sectionId → placement (null = hidden) */
  panels: Record<string, { side: Side; doubleSided: boolean } | null>;
}

export interface SceneCallbacks {
  onSectionPick?: (sectionId: string) => void;
}

export interface ModelInfo {
  modelAssetId: string;
  fabricParts: Record<string, { triangles: number }>;
  frameMeshCount: number;
  footprintMeters: number;
}

interface SectionMaterials {
  outer: THREE.MeshStandardMaterial;
  innerPrint: THREE.MeshStandardMaterial;
}

interface Anim {
  start: number;
  duration: number;
  step: (t: number) => void;
  done?: () => void;
}

const BG_DAY = new THREE.Color('#e9edf2');
const BG_NIGHT = new THREE.Color('#0d1220');
const SIDE_THETA: Record<Side | 'top', number> = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2, top: 0 };

export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 200);
  readonly controls: OrbitControls;
  private textures: SectionTextureManager;
  private envTexture: THREE.Texture;
  private hemi = new THREE.HemisphereLight('#ffffff', '#9aa3ad', 1.1);
  private sun = new THREE.DirectionalLight('#ffffff', 2.2);
  private ground: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>;

  private sectionDefs = new Map<string, SectionDefinition>();
  private meshIdToSection = new Map<string, string>();
  private materials = new Map<string, SectionMaterials>();
  private plainBack = new THREE.MeshStandardMaterial({ color: '#f1f0ec', roughness: 0.9, side: THREE.BackSide });
  private trimMaterial = new THREE.MeshStandardMaterial({ color: '#2a2e35', roughness: 0.7 });
  private innerFabricMaterial = new THREE.MeshStandardMaterial({ color: '#d8d6d1', roughness: 0.9, side: THREE.DoubleSide });

  private modelRoot: THREE.Object3D | null = null;
  private proceduralRoot = new THREE.Group();
  private frameMaterial: THREE.MeshStandardMaterial | null = null;
  private fabricNormal: THREE.Texture | null = null;
  private sectionMeshes = new Map<string, THREE.Mesh[]>();
  private panelMeshes = new Map<string, { outer: THREE.Mesh; inner: THREE.Mesh; height: number }>();
  private led: THREE.Group | null = null;
  private metrics: FrameMetrics | null = null;
  private visibility: SceneVisibility | null = null;
  private night = false;

  private raycaster = new THREE.Raycaster();
  private pointerDown: { x: number; y: number } | null = null;
  private resizeObserver: ResizeObserver;
  private rafId = 0;
  private dirty = true;
  private anims: Anim[] = [];
  private loadToken = 0;
  private disposed = false;

  constructor(private container: HTMLElement, sections: SectionDefinition[], private callbacks: SceneCallbacks = {}) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping; // keeps printed brand colours close to their sRGB values
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.className = 'viewer-canvas';
    this.renderer.domElement.setAttribute('aria-label', '3D canopy preview. Drag to rotate, scroll to zoom, right-drag to pan.');
    container.appendChild(this.renderer.domElement);

    this.textures = new SectionTextureManager(this.renderer.capabilities.getMaxAnisotropy());
    for (const s of sections) {
      this.sectionDefs.set(s.id, s);
      for (const m of s.meshIds) this.meshIdToSection.set(m, s.id);
    }

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.55;
    this.scene.background = BG_DAY.clone();

    this.sun.position.set(6, 10, 7);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -5;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 5;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.hemi, this.sun);

    this.ground = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.MeshStandardMaterial({ color: '#d7dce2', roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.proceduralRoot.name = 'procedural-parts';
    this.scene.add(this.proceduralRoot);

    this.camera.position.set(5, 3, 7);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.addEventListener('change', this.markDirty);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointermove', this.onPointerMove);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.rafId = requestAnimationFrame(this.tick);
  }

  // ---------------------------------------------------------------- render loop

  private markDirty = () => {
    this.dirty = true;
  };

  /** Renders on demand: only when controls moved, a texture changed or an animation runs. */
  private tick = (now: number) => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.tick);
    const moved = this.controls.update();
    if (this.anims.length) {
      this.anims = this.anims.filter((a) => {
        const t = Math.min(1, (now - a.start) / a.duration);
        a.step(t);
        if (t >= 1) a.done?.();
        return t < 1;
      });
      this.dirty = true;
    }
    if (moved || this.dirty) {
      this.renderer.render(this.scene, this.camera);
      this.dirty = false;
    }
  };

  private resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, true);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  // ---------------------------------------------------------------- model loading

  async loadModel(url: string, modelAssetId: string, footprintMeters: number, onProgress?: (fraction: number) => void): Promise<ModelInfo> {
    const token = ++this.loadToken;
    const loader = new GLTFLoader();
    const gltf: GLTF = await loader.loadAsync(url, (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(e.loaded / e.total);
    });
    if (token !== this.loadToken || this.disposed) {
      disposeObject(gltf.scene);
      throw new DOMException('superseded', 'AbortError');
    }
    this.clearModel();
    const info = this.processModel(gltf.scene, modelAssetId, footprintMeters);
    this.scene.add(gltf.scene);
    this.modelRoot = gltf.scene;
    this.frameCamera();
    if (this.visibility) this.setVisibility(this.visibility);
    this.dirty = true;
    return info;
  }

  private sectionMaterial(sectionId: string): SectionMaterials {
    let m = this.materials.get(sectionId);
    if (m) return m;
    const def = this.sectionDefs.get(sectionId)!;
    const map = this.textures.getTexture(sectionId, def.designWidth, def.designHeight);
    const fromModel = def.geometrySource === 'model';
    m = {
      outer: new THREE.MeshStandardMaterial({ map, roughness: 0.82, metalness: 0, side: fromModel ? THREE.DoubleSide : THREE.FrontSide, name: `print:${sectionId}` }),
      innerPrint: new THREE.MeshStandardMaterial({ map, roughness: 0.82, metalness: 0, side: THREE.BackSide, name: `print-inner:${sectionId}` }),
    };
    this.materials.set(sectionId, m);
    return m;
  }

  private processModel(root: THREE.Object3D, modelAssetId: string, footprintMeters: number): ModelInfo {
    root.updateMatrixWorld(true);
    const fabricNode = root.getObjectByName('fabric');
    if (!fabricNode) throw new Error('Model has no "fabric" node – cannot map print sections.');

    // 1. Frame: every mesh outside the fabric node (legs + mechanism). Share one cloned material.
    const frameMeshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !isDescendant(o, fabricNode)) frameMeshes.push(o as THREE.Mesh);
    });
    const srcFrameMat = frameMeshes[0]?.material as THREE.MeshStandardMaterial | undefined;
    if (srcFrameMat) {
      this.frameMaterial = srcFrameMat.clone();
      for (const m of frameMeshes) {
        const old = m.material as THREE.Material;
        m.material = this.frameMaterial;
        if (old !== srcFrameMat) old.dispose();
        m.castShadow = true;
        m.userData.part = 'frame';
      }
      srcFrameMat.dispose();
    }

    // 2. Fabric: split outer "fabric_Mat" primitive into logical sections with fresh UVs.
    const fabricMeshes: THREE.Mesh[] = [];
    fabricNode.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) fabricMeshes.push(o as THREE.Mesh);
    });
    const outer = fabricMeshes.find((m) => (m.material as THREE.Material).name === 'fabric_Mat');
    if (!outer) throw new Error('Model has no "fabric_Mat" primitive.');
    for (const m of fabricMeshes) {
      if (m === outer) continue;
      (m.material as THREE.Material).dispose();
      m.material = this.innerFabricMaterial; // "Inner_fabric": canopy underside
      m.castShadow = true;
    }

    const srcMat = outer.material as THREE.MeshStandardMaterial;
    if (srcMat.normalMap) {
      this.fabricNormal = srcMat.normalMap.clone();
      this.fabricNormal.channel = 1; // original atlas UVs are kept in uv1
      this.fabricNormal.needsUpdate = true;
    }
    const soup = outer.geometry.index ? outer.geometry.toNonIndexed() : outer.geometry;
    const pos = soup.getAttribute('position') as THREE.BufferAttribute;
    const nor = soup.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uv0 = soup.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const classified = classifyFabric(pos.array as Float32Array);

    const byPart = new Map<FabricPart, number[]>();
    classified.triangleParts.forEach((p, t) => {
      let arr = byPart.get(p);
      if (!arr) byPart.set(p, (arr = []));
      arr.push(t);
    });

    this.sectionMeshes.clear();
    const parent = outer.parent!;
    for (const [part, tris] of byPart) {
      const n = tris.length * 3;
      const P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), U1 = new Float32Array(n * 2);
      tris.forEach((t, k) => {
        for (let v = 0; v < 3; v++) {
          const src = t * 3 + v, dst = k * 3 + v;
          P[dst * 3] = pos.getX(src); P[dst * 3 + 1] = pos.getY(src); P[dst * 3 + 2] = pos.getZ(src);
          if (nor) { N[dst * 3] = nor.getX(src); N[dst * 3 + 1] = nor.getY(src); N[dst * 3 + 2] = nor.getZ(src); }
          U[dst * 2] = classified.uvs[src * 2]; U[dst * 2 + 1] = classified.uvs[src * 2 + 1];
          if (uv0) { U1[dst * 2] = uv0.getX(src); U1[dst * 2 + 1] = uv0.getY(src); }
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      g.setAttribute('uv1', new THREE.BufferAttribute(U1, 2));
      if (!nor) g.computeVertexNormals();
      g.computeBoundingSphere();

      const sectionId = this.meshIdToSection.get(part);
      let material: THREE.Material = this.trimMaterial;
      if (sectionId) {
        const sm = this.sectionMaterial(sectionId);
        sm.outer.normalMap = this.fabricNormal;
        sm.outer.normalScale.set(0.6, 0.6);
        sm.outer.needsUpdate = true;
        material = sm.outer;
      }
      const mesh = new THREE.Mesh(g, material);
      mesh.name = part;
      mesh.userData = { meshId: part, sectionId };
      mesh.position.copy(outer.position);
      mesh.quaternion.copy(outer.quaternion);
      mesh.scale.copy(outer.scale);
      mesh.castShadow = true;
      parent.add(mesh);
      if (sectionId) this.sectionMeshes.set(sectionId, [mesh]);
    }
    parent.remove(outer);
    outer.geometry.dispose();
    if (soup !== outer.geometry) soup.dispose();
    srcMat.map?.dispose();
    srcMat.metalnessMap?.dispose();
    srcMat.roughnessMap?.dispose();
    srcMat.normalMap?.dispose(); // the clone keeps the image source alive
    srcMat.dispose();

    // 3. Scale to the real footprint (10 ft) using the frame width, centre on origin, sit on ground.
    const frameBox = new THREE.Box3();
    frameMeshes.forEach((m) => frameBox.expandByObject(m));
    const frameWidth = frameBox.isEmpty() ? 2 * classified.halfExtent : Math.max(frameBox.max.x - frameBox.min.x, frameBox.max.z - frameBox.min.z);
    root.scale.setScalar(footprintMeters / frameWidth);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    root.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    root.updateMatrixWorld(true);

    // 4. Measure where hanging walls go (bottom of valances) and build procedural panels.
    const valanceBox = new THREE.Box3();
    for (const s of ['front', 'right', 'back', 'left']) {
      const m = this.sectionMeshes.get(`valance-${s}`)?.[0];
      if (m) valanceBox.expandByObject(m);
    }
    this.metrics = { half: footprintMeters / 2, wallTop: valanceBox.isEmpty() ? 2 : valanceBox.min.y };
    this.buildProceduralParts(this.metrics);

    const fabricParts = Object.fromEntries(Object.entries(classified.stats).map(([k, v]) => [k, { triangles: v.triangles }]));
    return { modelAssetId, fabricParts, frameMeshCount: frameMeshes.length, footprintMeters };
  }

  private buildProceduralParts(metrics: FrameMetrics) {
    disposeObject(this.proceduralRoot, [this.plainBack, ...this.allSectionMaterials()]);
    this.proceduralRoot.clear();
    this.panelMeshes.clear();
    for (const def of this.sectionDefs.values()) {
      if (def.geometrySource !== 'procedural') continue;
      const isHalf = def.group === 'Half walls';
      const width = metrics.half * 2 - 0.04;
      const height = isHalf ? Math.min(0.95, metrics.wallTop * 0.42) : metrics.wallTop - 0.01;
      const mats = this.sectionMaterial(def.id);
      const outer = new THREE.Mesh(createPanelGeometry(width, height, false), mats.outer);
      const inner = new THREE.Mesh(createPanelGeometry(width, height, true), this.plainBack);
      const group = new THREE.Group();
      group.name = `proc:${def.id}`;
      group.add(outer, inner);
      outer.castShadow = inner.castShadow = true;
      outer.userData = { meshId: def.meshIds[0], sectionId: def.id };
      inner.userData = { meshId: def.meshIds[1], sectionId: def.id };
      group.visible = false;
      this.proceduralRoot.add(group);
      this.panelMeshes.set(def.id, { outer, inner, height });
      this.sectionMeshes.set(def.id, [outer, inner]);
    }
    this.led = createLedStrips(metrics);
    this.led.visible = false;
    this.proceduralRoot.add(this.led);
  }

  private allSectionMaterials(): THREE.Material[] {
    return [...this.materials.values()].flatMap((m) => [m.outer, m.innerPrint]);
  }

  private clearModel() {
    if (this.modelRoot) {
      this.scene.remove(this.modelRoot);
      disposeObject(this.modelRoot, [this.innerFabricMaterial, this.trimMaterial, ...this.allSectionMaterials()]);
      this.modelRoot = null;
    }
    this.frameMaterial?.dispose();
    this.frameMaterial = null;
    this.fabricNormal?.dispose();
    this.fabricNormal = null;
  }

  private frameCamera() {
    if (!this.modelRoot) return;
    const box = new THREE.Box3().setFromObject(this.modelRoot);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    this.controls.target.set(0, size.y * 0.5, 0);
    this.controls.minDistance = maxDim * 0.6;
    this.controls.maxDistance = maxDim * 5;
    const sph = new THREE.Spherical(maxDim * 2.3, 1.2, 0.62);
    this.camera.position.setFromSpherical(sph).add(this.controls.target);
    this.camera.near = maxDim / 100;
    this.camera.far = maxDim * 40;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  resetView() {
    this.frameCamera();
    this.dirty = true;
  }

  // ---------------------------------------------------------------- configuration → scene

  updateSections(sections: Record<string, SectionConfiguration>, assets: Record<string, AssetRecord>, assetVersion: number) {
    let changed = false;
    for (const s of Object.values(sections)) {
      if (!this.sectionDefs.has(s.sectionId)) continue;
      this.sectionMaterial(s.sectionId); // make sure texture exists
      changed = this.textures.update(s, assets, assetVersion) || changed;
    }
    // The apex trim (not a print surface) follows the front roof colour so it blends in.
    const roof = sections['roof-front'];
    if (roof && '#' + this.trimMaterial.color.getHexString() !== roof.backgroundColor.toLowerCase()) {
      this.trimMaterial.color.set(roof.backgroundColor);
      changed = true;
    }
    if (changed) this.dirty = true;
  }

  setVisibility(v: SceneVisibility) {
    this.visibility = v;
    if (this.frameMaterial) {
      const ghost = v.frame === 'ghost';
      this.frameMaterial.transparent = ghost;
      this.frameMaterial.opacity = ghost ? 0.12 : 1;
      this.frameMaterial.depthWrite = !ghost;
      this.frameMaterial.needsUpdate = true;
    }
    if (this.led) this.led.visible = v.led;
    if (this.metrics) {
      for (const [id, p] of this.panelMeshes) {
        const place = v.panels[id];
        const group = p.outer.parent!;
        group.visible = !!place;
        if (!place) continue;
        // Half walls sit slightly outside full walls when sharing a side.
        const inset = this.sectionDefs.get(id)?.group === 'Half walls' ? -0.015 : 0.01;
        placePanel(p.outer, place.side, this.metrics, p.height, inset);
        placePanel(p.inner, place.side, this.metrics, p.height, inset);
        p.inner.material = place.doubleSided ? this.sectionMaterial(id).innerPrint : this.plainBack;
      }
    }
    this.dirty = true;
  }

  setNightMode(on: boolean) {
    this.night = on;
    (this.scene.background as THREE.Color).copy(on ? BG_NIGHT : BG_DAY);
    this.hemi.intensity = on ? 0.06 : 1.1;
    this.sun.intensity = on ? 0.08 : 2.2;
    this.scene.environmentIntensity = on ? 0.06 : 0.55;
    this.ground.material.color.set(on ? '#161c2a' : '#d7dce2');
    this.dirty = true;
  }

  get isNight() {
    return this.night;
  }

  /** Brief emissive pulse on a section so the customer sees which surface they are editing. */
  highlightSection(sectionId: string) {
    const m = this.materials.get(sectionId);
    if (!m) return;
    const mats = [m.outer, m.innerPrint];
    mats.forEach((x) => x.emissive.set('#ffffff'));
    this.anims.push({
      start: performance.now(),
      duration: 1100,
      step: (t) => mats.forEach((x) => (x.emissiveIntensity = 0.45 * Math.sin(Math.PI * t) * (1 - t * 0.3))),
      done: () => mats.forEach((x) => (x.emissiveIntensity = 0)),
    });
    this.dirty = true;
  }

  /** Smoothly orbits the camera to look at one side of the tent. */
  focusSide(side: Side | 'top') {
    const target = this.controls.target;
    const offset = this.camera.position.clone().sub(target);
    const from = new THREE.Spherical().setFromVector3(offset);
    const toTheta = SIDE_THETA[side] + (side === 'top' ? from.theta : 0.35);
    let dTheta = toTheta - from.theta;
    dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
    const toPhi = side === 'top' ? 0.45 : THREE.MathUtils.clamp(from.phi, 1.0, 1.3);
    const startTheta = from.theta, startPhi = from.phi;
    this.anims.push({
      start: performance.now(),
      duration: 650,
      step: (t) => {
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        const s = new THREE.Spherical(from.radius, startPhi + (toPhi - startPhi) * e, startTheta + dTheta * e);
        this.camera.position.setFromSpherical(s).add(target);
        this.camera.lookAt(target);
      },
    });
  }

  /**
   * Captures the 3D preview as a PNG data URL at a fixed resolution (for the PDF).
   * Rendering + readback happen synchronously, so the on-screen canvas never shows the capture view.
   */
  capture(width = 1400, height = 1000, view?: { theta: number; phi: number }): string {
    const prevSize = this.renderer.getSize(new THREE.Vector2());
    const prevRatio = this.renderer.getPixelRatio();
    const prevPos = this.camera.position.clone();
    const prevAspect = this.camera.aspect;
    for (const m of this.materials.values()) m.outer.emissiveIntensity = m.innerPrint.emissiveIntensity = 0;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    if (view) {
      const r = prevPos.clone().sub(this.controls.target).length();
      this.camera.position.setFromSpherical(new THREE.Spherical(r, view.phi, view.theta)).add(this.controls.target);
      this.camera.lookAt(this.controls.target);
    }
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    this.renderer.setPixelRatio(prevRatio);
    this.renderer.setSize(prevSize.x, prevSize.y, false);
    this.camera.position.copy(prevPos);
    this.camera.lookAt(this.controls.target);
    this.camera.aspect = prevAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    return url;
  }

  // ---------------------------------------------------------------- debug / test hooks

  /** Mesh → section → texture mapping, for verification in tests and the browser console. */
  debugMeshes() {
    const out: { mesh: string; meshId: string; sectionId: string; texture: string | null; visible: boolean }[] = [];
    for (const [sectionId, meshes] of this.sectionMeshes)
      for (const m of meshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        out.push({ mesh: m.name, meshId: m.userData.meshId, sectionId, texture: mat.map?.name ?? null, visible: isVisible(m) });
      }
    return out;
  }

  /**
   * Renders the current view and reads back the on-screen colour of a visible point of the given
   * section (found by ray-casting triangle centroids). Proves the 2D design reached the 3D frame.
   */
  debugSampleSection(sectionId: string): { rgb: [number, number, number]; x: number; y: number } | null {
    const mesh = this.sectionMeshes.get(sectionId)?.find((m) => isVisible(m) && m.userData.meshId?.endsWith(':inner') !== true);
    if (!mesh) return null;
    this.renderer.render(this.scene, this.camera);
    const pos = mesh.geometry.getAttribute('position');
    const triCount = Math.floor(pos.count / 3);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const gl = this.renderer.getContext();
    const stride = Math.max(1, Math.floor(triCount / 200));
    const p = new THREE.Vector3();
    const hitsMesh = (nx: number, ny: number) => {
      this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
      const hit = this.raycaster.intersectObjects(this.scene.children, true).find((h) => isVisible(h.object) && (h.object as THREE.Mesh).isMesh && h.object !== this.ground);
      return hit?.object === mesh;
    };
    // Visible points of the section, then the one nearest their screen-space centre whose
    // neighbourhood (±4 px) is entirely this mesh – avoids seams and overlapping hip strips.
    const candidates: THREE.Vector2[] = [];
    for (let t = Math.floor(stride / 2); t < triCount; t += stride) {
      p.set(0, 0, 0);
      for (let v = 0; v < 3; v++) p.add(new THREE.Vector3().fromBufferAttribute(pos, t * 3 + v));
      p.divideScalar(3).applyMatrix4(mesh.matrixWorld);
      const ndc = p.clone().project(this.camera);
      if (Math.abs(ndc.x) > 0.95 || Math.abs(ndc.y) > 0.95) continue;
      if (hitsMesh(ndc.x, ndc.y)) candidates.push(new THREE.Vector2(ndc.x, ndc.y));
    }
    if (!candidates.length) return null;
    const mean = candidates.reduce((a, c) => a.add(c), new THREE.Vector2()).divideScalar(candidates.length);
    candidates.sort((a, b) => a.distanceTo(mean) - b.distanceTo(mean));
    const dx = 8 / size.x, dy = 8 / size.y;
    const best = candidates.find((c) => [[dx, 0], [-dx, 0], [0, dy], [0, -dy]].every(([ox, oy]) => hitsMesh(c.x + ox, c.y + oy))) ?? candidates[0];
    const x = Math.round(((best.x + 1) / 2) * size.x);
    const y = Math.round(((best.y + 1) / 2) * size.y);
    this.renderer.render(this.scene, this.camera);
    const px = new Uint8Array(4);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return { rgb: [px[0], px[1], px[2]], x, y: size.y - y };
  }

  // ---------------------------------------------------------------- picking

  private pick(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const candidates: THREE.Object3D[] = [];
    for (const meshes of this.sectionMeshes.values()) for (const m of meshes) if (isVisible(m)) candidates.push(m);
    const hit = this.raycaster.intersectObjects(candidates, false)[0];
    return (hit?.object.userData.sectionId as string | undefined) ?? null;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.pointerDown = { x: e.clientX, y: e.clientY };
  };

  private onPointerUp = (e: PointerEvent) => {
    const d = this.pointerDown;
    this.pointerDown = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || e.button !== 0) return;
    const id = this.pick(e.clientX, e.clientY);
    if (id) this.callbacks.onSectionPick?.(id);
  };

  private hoverPending = false;
  private onPointerMove = (e: PointerEvent) => {
    if (this.pointerDown || this.hoverPending || e.pointerType !== 'mouse') return;
    this.hoverPending = true;
    requestAnimationFrame(() => {
      this.hoverPending = false;
      this.renderer.domElement.style.cursor = this.pick(e.clientX, e.clientY) ? 'pointer' : 'grab';
    });
  };

  // ---------------------------------------------------------------- cleanup

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointermove', this.onPointerMove);
    this.controls.removeEventListener('change', this.markDirty);
    this.controls.dispose();
    this.clearModel();
    disposeObject(this.scene);
    this.allSectionMaterials().forEach((m) => m.dispose());
    [this.plainBack, this.trimMaterial, this.innerFabricMaterial].forEach((m) => m.dispose());
    this.textures.dispose();
    this.envTexture.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    el.remove();
  }
}

function isDescendant(o: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

function isVisible(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Disposes geometries/materials/textures in a subtree, except shared materials listed in `keep`. */
function disposeObject(root: THREE.Object3D, keep: THREE.Material[] = []) {
  const keepSet = new Set(keep);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (!mat || keepSet.has(mat)) continue;
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture && !(v instanceof THREE.CanvasTexture)) v.dispose();
      mat.dispose();
    }
  });
}
