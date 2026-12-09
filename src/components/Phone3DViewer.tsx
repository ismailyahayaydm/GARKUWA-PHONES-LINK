import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { ChevronDown, ChevronUp, RotateCw, Layers } from 'lucide-react';
import { Model3DPreset, PhoneItem } from '../types';

interface Phone3DViewerProps {
  phone: PhoneItem;
  onRequestPrice: (phone: PhoneItem) => void;
}

type CameraPreset = 'hero' | 'front' | 'camera' | 'edge';

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; label: string }> = {
  hero: { pos: [2.35, 0.85, 3.35], label: '3/4 Hero' },
  front: { pos: [0, 0.15, 3.8], label: 'Front Screen' },
  camera: { pos: [-0.9, 0.55, -3.55], label: 'Camera Island' },
  edge: { pos: [3.65, 0.25, 0.55], label: 'Side Profile' },
};

const FINISH_SWATCHES = [
  { name: 'Royal Sapphire', hex: '#1D4ED8' },
  { name: 'Champagne Gold', hex: '#C9A23F' },
  { name: 'Obsidian Matte', hex: '#1E2433' },
  { name: 'Porcelain Pearl', hex: '#D8DEE9' },
  { name: 'Emerald Teal', hex: '#0F766E' },
];

const _targetPos = new THREE.Vector3();

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function createScreenTexture(phoneName: string, brand: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 1024);
    grad.addColorStop(0, '#071430');
    grad.addColorStop(0.45, '#13316B');
    grad.addColorStop(1, '#050B1A');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 1024);

    // Golden flowing silk curves
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
    ctx.lineWidth = 5;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo(-40, 420 + i * 65);
      ctx.bezierCurveTo(160, 260 + i * 40, 350, 740 - i * 45, 560, 490 + i * 50);
      ctx.stroke();
    }

    // Soft radial gold glow
    const glow = ctx.createRadialGradient(256, 480, 20, 256, 480, 260);
    glow.addColorStop(0, 'rgba(212, 175, 55, 0.28)');
    glow.addColorStop(1, 'rgba(212, 175, 55, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 512, 1024);

    // Lockscreen clock
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 96px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('09:41', 256, 220);

    ctx.fillStyle = '#E5C158';
    ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('GARKUWA PHONES LINKS', 256, 270);

    // Brand + model badge
    ctx.fillStyle = 'rgba(6, 16, 36, 0.72)';
    ctx.beginPath();
    ctx.roundRect(56, 760, 400, 124, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#D4AF37';
    ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`${brand.toUpperCase()} · BRAND NEW SEALED`, 256, 808);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
    const shortName = phoneName.length > 24 ? `${phoneName.slice(0, 22)}...` : phoneName;
    ctx.fillText(shortName, 256, 852);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
    grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.22)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildCameraIsland(
  preset: Model3DPreset,
  goldMat: THREE.Material,
  darkGlassMat: THREE.Material,
  lensMat: THREE.Material,
): THREE.Group {
  const islandGroup = new THREE.Group();

  const addLens = (x: number, y: number, z: number, radius: number) => {
    const ringGeo = new THREE.CylinderGeometry(radius, radius, 0.032, 32);
    ringGeo.rotateX(Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, goldMat);
    ring.position.set(x, y, z);
    islandGroup.add(ring);

    const glassGeo = new THREE.CylinderGeometry(radius * 0.72, radius * 0.72, 0.038, 32);
    glassGeo.rotateX(Math.PI / 2);
    const glass = new THREE.Mesh(glassGeo, lensMat);
    glass.position.set(x, y, z - 0.004);
    islandGroup.add(glass);
  };

  if (preset === 'pixel-visor') {
    const visorShape = createRoundedRectShape(1.06, 0.34, 0.14);
    const visorGeo = new THREE.ExtrudeGeometry(visorShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 3,
    });
    const visor = new THREE.Mesh(visorGeo, darkGlassMat);
    visor.position.set(0, 0.62, -0.04);
    visor.rotation.y = Math.PI;
    islandGroup.add(visor);

    addLens(-0.28, 0.62, -0.055, 0.105);
    addLens(0.02, 0.62, -0.055, 0.105);
    addLens(0.32, 0.62, -0.055, 0.07);
  } else if (preset === 'triple-cam') {
    addLens(-0.34, 0.82, -0.035, 0.11);
    addLens(-0.34, 0.56, -0.035, 0.11);
    addLens(-0.34, 0.30, -0.035, 0.11);

    const flashGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.02, 24);
    flashGeo.rotateX(Math.PI / 2);
    const flash = new THREE.Mesh(flashGeo, goldMat);
    flash.position.set(-0.12, 0.72, -0.02);
    islandGroup.add(flash);
  } else {
    const bumpShape = createRoundedRectShape(0.46, 0.84, 0.1);
    const bumpGeo = new THREE.ExtrudeGeometry(bumpShape, {
      depth: 0.035,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 3,
    });
    const bump = new THREE.Mesh(bumpGeo, darkGlassMat);
    bump.position.set(-0.28, 0.58, -0.03);
    bump.rotation.y = Math.PI;
    islandGroup.add(bump);

    addLens(-0.28, 0.82, -0.055, 0.1);
    addLens(-0.28, 0.58, -0.055, 0.1);
    addLens(-0.28, 0.34, -0.055, 0.1);
  }

  return islandGroup;
}

export function Phone3DViewer({ phone, onRequestPrice }: Phone3DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [preset, setPreset] = useState<CameraPreset>('hero');
  const [autoRotate, setAutoRotate] = useState(true);
  const [explodeAmount, setExplodeAmount] = useState(0);
  const [finishHex, setFinishHex] = useState(phone.accentHex || '#1D4ED8');
  const [controlsCollapsed, setControlsCollapsed] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const stateRef = useRef({
    preset: 'hero' as CameraPreset,
    autoRotate: true,
    explodeAmount: 0,
    finishHex: phone.accentHex || '#1D4ED8',
    phoneName: phone.name,
    brand: phone.brand,
    model3dPreset: phone.model3dPreset,
    needsCameraMove: false,
  });

  useEffect(() => {
    setFinishHex(phone.accentHex || '#1D4ED8');
  }, [phone.id, phone.accentHex]);

  useEffect(() => {
    stateRef.current.preset = preset;
    stateRef.current.autoRotate = autoRotate;
    stateRef.current.explodeAmount = explodeAmount;
    stateRef.current.finishHex = finishHex;
    stateRef.current.phoneName = phone.name;
    stateRef.current.brand = phone.brand;
    stateRef.current.model3dPreset = phone.model3dPreset;
  }, [preset, autoRotate, explodeAmount, finishHex, phone]);

  const rebuildModelCallbackRef = useRef<(() => void) | null>(null);
  const triggerRenderRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    rebuildModelCallbackRef.current?.();
  }, [phone.id, phone.model3dPreset, finishHex]);

  useEffect(() => {
    triggerRenderRef.current?.();
  }, [explodeAmount, autoRotate, preset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = container.clientWidth || 720;
    const height = container.clientHeight || 500;
    const isMobileViewport = window.innerWidth < 768;
    renderer.setSize(width, height);
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, isMobileViewport ? 1.5 : 2),
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = isMobileViewport ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const onContextRestored = () => setWebglUnavailable(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x061024, 0.045);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 50);
    camera.position.set(...CAMERA_PRESETS.hero.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 2.4;
    controls.maxDistance = 6.5;
    controls.enablePan = false;
    controls.target.set(0, 0.12, 0);

    controls.addEventListener('start', () => {
      stateRef.current.needsCameraMove = false;
    });

    // 3-Point Studio Lighting + Area Softboxes on Hardware GL
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0b132b, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4d6, 2.2);
    keyLight.position.set(4, 6, 4);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      const shadowSize = isMobileViewport ? 512 : 1024;
      keyLight.shadow.mapSize.width = shadowSize;
      keyLight.shadow.mapSize.height = shadowSize;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 16;
      const d = 3;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x3b82f6, 1.5);
    rimLight.position.set(-4, 3, -4);
    scene.add(rimLight);

    if (!isSoftwareGl && !isMobileViewport) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xffe9a3, 3.2, 2.5, 4);
      softbox.position.set(2.5, 2.5, 3);
      softbox.lookAt(0, 0, 0);
      scene.add(softbox);
    }

    // Royal Blue & Gold Studio Pedestal
    const plinthGroup = new THREE.Group();
    const plinthBaseGeo = new THREE.CylinderGeometry(1.45, 1.62, 0.14, 64);
    const plinthBaseMat = new THREE.MeshStandardMaterial({
      color: 0x0b1b3b,
      roughness: 0.32,
      metalness: 0.55,
    });
    const plinthBase = new THREE.Mesh(plinthBaseGeo, plinthBaseMat);
    plinthBase.position.y = -1.42;
    plinthBase.receiveShadow = true;
    plinthGroup.add(plinthBase);

    const goldRingGeo = new THREE.TorusGeometry(1.46, 0.022, 16, 64);
    goldRingGeo.rotateX(Math.PI / 2);
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4af37,
      metalness: 0.95,
      roughness: 0.18,
      anisotropy: 0.7,
    });
    const goldRing = new THREE.Mesh(goldRingGeo, goldMat);
    goldRing.position.y = -1.35;
    plinthGroup.add(goldRing);

    const shadowPlaneGeo = new THREE.PlaneGeometry(2.8, 2.8);
    shadowPlaneGeo.rotateX(-Math.PI / 2);
    const shadowTex = createContactShadowTexture();
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.position.y = -1.33;
    plinthGroup.add(shadowPlane);
    scene.add(plinthGroup);

    // Smartphone Assembly Group
    const phoneGroup = new THREE.Group();
    phoneGroup.position.y = 0.08;
    scene.add(phoneGroup);

    const screenLayer = new THREE.Group();
    const chassisLayer = new THREE.Group();
    const backLayer = new THREE.Group();
    const cameraLayer = new THREE.Group();
    phoneGroup.add(chassisLayer, screenLayer, backLayer, cameraLayer);

    const frameMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4af37,
      metalness: 0.92,
      roughness: 0.22,
      anisotropy: 0.65,
      clearcoat: 0.35,
    });

    const backGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(stateRef.current.finishHex),
      metalness: 0.22,
      roughness: 0.28,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    });

    const darkGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0x090d16,
      metalness: 0.15,
      roughness: 0.08,
      clearcoat: 1.0,
    });

    const lensMat = new THREE.MeshPhysicalMaterial({
      color: 0x050a18,
      metalness: 0.6,
      roughness: 0.04,
      clearcoat: 1.0,
    });

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let currentScreenTex = createScreenTexture(
      stateRef.current.phoneName,
      stateRef.current.brand,
      maxAniso,
    );
    const screenMat = new THREE.MeshStandardMaterial({
      map: currentScreenTex,
      roughness: 0.14,
      metalness: 0.08,
      emissive: 0x0c1b3a,
      emissiveIntensity: 0.4,
    });

    const buildPhoneParts = () => {
      // Clear previous geometries
      const disposeGroup = (grp: THREE.Group) => {
        while (grp.children.length > 0) {
          const child = grp.children[0];
          grp.remove(child);
          child.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.geometry.dispose();
            }
          });
        }
      };
      disposeGroup(chassisLayer);
      disposeGroup(screenLayer);
      disposeGroup(backLayer);
      disposeGroup(cameraLayer);

      const isFoldable = stateRef.current.model3dPreset === 'foldable';
      const phoneW = isFoldable ? 1.48 : 1.12;
      const phoneH = isFoldable ? 2.24 : 2.34;
      const radius = isFoldable ? 0.11 : 0.15;

      // 1. Metallic Chassis Frame
      const frameShape = createRoundedRectShape(phoneW, phoneH, radius);
      const frameGeo = new THREE.ExtrudeGeometry(frameShape, {
        depth: 0.11,
        bevelEnabled: true,
        bevelThickness: 0.015,
        bevelSize: 0.015,
        bevelSegments: 4,
      });
      frameGeo.center();
      const frameMesh = new THREE.Mesh(frameGeo, frameMat);
      frameMesh.castShadow = true;
      chassisLayer.add(frameMesh);

      // Side buttons (Power + Volume)
      const btnGeo = new THREE.BoxGeometry(0.025, 0.24, 0.04);
      const powerBtn = new THREE.Mesh(btnGeo, frameMat);
      powerBtn.position.set(phoneW / 2 + 0.02, 0.3, 0);
      chassisLayer.add(powerBtn);

      const volGeo = new THREE.BoxGeometry(0.025, 0.36, 0.04);
      const volBtn = new THREE.Mesh(volGeo, frameMat);
      volBtn.position.set(phoneW / 2 + 0.02, 0.68, 0);
      chassisLayer.add(volBtn);

      // Bottom USB-C port
      const usbGeo = new THREE.BoxGeometry(0.22, 0.02, 0.05);
      const usbMesh = new THREE.Mesh(usbGeo, darkGlassMat);
      usbMesh.position.set(0, -phoneH / 2 - 0.01, 0);
      chassisLayer.add(usbMesh);

      // 2. Front AMOLED Screen + Bezel
      const bezelShape = createRoundedRectShape(phoneW - 0.04, phoneH - 0.04, radius - 0.02);
      const bezelGeo = new THREE.ShapeGeometry(bezelShape, 24);
      const bezelMesh = new THREE.Mesh(bezelGeo, darkGlassMat);
      bezelMesh.position.z = 0.072;
      screenLayer.add(bezelMesh);

      const screenGeo = new THREE.PlaneGeometry(phoneW - 0.1, phoneH - 0.1);
      const screenMesh = new THREE.Mesh(screenGeo, screenMat);
      screenMesh.position.z = 0.075;
      screenLayer.add(screenMesh);

      // 3. Frosted Rear Glass Backplate
      backGlassMat.color.set(stateRef.current.finishHex);
      const backShape = createRoundedRectShape(phoneW - 0.04, phoneH - 0.04, radius - 0.02);
      const backGeo = new THREE.ShapeGeometry(backShape, 24);
      const backMesh = new THREE.Mesh(backGeo, backGlassMat);
      backMesh.position.z = -0.072;
      backMesh.rotation.y = Math.PI;
      backLayer.add(backMesh);

      // Foldable Hinge spine if foldable
      if (isFoldable) {
        const hingeGeo = new THREE.CylinderGeometry(0.045, 0.045, phoneH - 0.06, 24);
        const hingeMesh = new THREE.Mesh(hingeGeo, frameMat);
        hingeMesh.position.set(0, 0, -0.04);
        backLayer.add(hingeMesh);
      }

      // 4. Camera Island
      const island = buildCameraIsland(
        stateRef.current.model3dPreset,
        goldMat,
        darkGlassMat,
        lensMat,
      );
      island.position.z = -0.075;
      cameraLayer.add(island);
    };

    buildPhoneParts();

    rebuildModelCallbackRef.current = () => {
      currentScreenTex.dispose();
      currentScreenTex = createScreenTexture(
        stateRef.current.phoneName,
        stateRef.current.brand,
        maxAniso,
      );
      screenMat.map = currentScreenTex;
      screenMat.needsUpdate = true;
      buildPhoneParts();
      requestRender();
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();
    let isInViewport = true;
    let isTabVisible = !document.hidden;

    function isActivelyVisible() {
      return isInViewport && isTabVisible;
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (!isActivelyVisible()) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(step);
    }

    triggerRenderRef.current = requestRender;

    function step(now: number) {
      renderDirty = false;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Exponential damping for exploded view layers
      const targetExplode = stateRef.current.explodeAmount;
      screenLayer.position.z = THREE.MathUtils.damp(screenLayer.position.z, targetExplode * 0.48, 8, dt);
      backLayer.position.z = THREE.MathUtils.damp(backLayer.position.z, -targetExplode * 0.35, 8, dt);
      cameraLayer.position.z = THREE.MathUtils.damp(cameraLayer.position.z, -targetExplode * 0.65, 8, dt);

      // Camera preset smoothing
      if (stateRef.current.needsCameraMove) {
        const dest = CAMERA_PRESETS[stateRef.current.preset].pos;
        _targetPos.set(dest[0], dest[1], dest[2]);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetPos.x, 6, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetPos.y, 6, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetPos.z, 6, dt);
        if (camera.position.distanceTo(_targetPos) < 0.02) {
          stateRef.current.needsCameraMove = false;
        }
      }

      if (stateRef.current.autoRotate && !isSoftwareGl) {
        phoneGroup.rotation.y += dt * 0.42;
      }

      controls.update();
      renderer.render(scene, camera);

      const keepAnimating =
        isActivelyVisible() &&
        ((stateRef.current.autoRotate && !isSoftwareGl) ||
          stateRef.current.needsCameraMove ||
          Math.abs(screenLayer.position.z - targetExplode * 0.48) > 0.002);

      const done = () => {
        renderBusy = false;
        if ((renderDirty || keepAnimating) && isActivelyVisible()) {
          requestRender();
        }
      };

      if (isSoftwareGl) afterDraw(done);
      else done();
    }

    controls.addEventListener('change', requestRender);
    requestRender();

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const entry = entries[0];
              if (!entry) return;
              isInViewport = entry.isIntersecting;
              if (isActivelyVisible()) {
                lastTime = performance.now();
                requestRender();
              }
            },
            { threshold: 0.05 },
          )
        : null;
    observer?.observe(container);

    const handleVisibilityChange = () => {
      isTabVisible = !document.hidden;
      if (isActivelyVisible()) {
        lastTime = performance.now();
        requestRender();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth || 720;
      const h = container.clientHeight || 500;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      currentScreenTex.dispose();
      shadowTex.dispose();
      envTex.dispose();
      frameMat.dispose();
      backGlassMat.dispose();
      darkGlassMat.dispose();
      lensMat.dispose();
      screenMat.dispose();
      plinthBaseMat.dispose();
      goldMat.dispose();
      shadowPlaneMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handlePresetClick = (p: CameraPreset) => {
    setPreset(p);
    setAutoRotate(false);
    stateRef.current.preset = p;
    stateRef.current.autoRotate = false;
    stateRef.current.needsCameraMove = true;
    triggerRenderRef.current?.();
  };

  return (
    <div className="relative w-full h-[520px] md:h-[580px] rounded-2xl overflow-hidden border border-[#D4AF37]/25 bg-gradient-to-b from-[#0A1836] via-[#061024] to-[#040B18]">
      {/* Top-Left Minimal Spec Header */}
      <div className="absolute top-4 left-4 right-4 z-10 flex flex-wrap items-center justify-between gap-3 pointer-events-none">
        <div className="pointer-events-auto bg-[#061024]/85 border border-[#D4AF37]/25 rounded-xl px-4 py-2.5">
          <div className="text-xs text-[#D4AF37] font-medium">
            {phone.brand} · {phone.category} · {phone.storage}
          </div>
          <div className="font-display text-base md:text-lg font-semibold text-white">
            {phone.name}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onRequestPrice(phone)}
          className="pointer-events-auto px-4 py-2.5 rounded-xl bg-[#D4AF37] text-[#061024] text-xs font-semibold hover:bg-[#E5C158] transition-colors whitespace-nowrap shrink-0 shadow-lg"
        >
          Ask WhatsApp Price
        </button>
      </div>

      {/* Isolated 3D WebGL Canvas Mount */}
      {webglUnavailable ? (
        <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center">
          <p className="font-display text-xl text-[#F5D061] mb-2">Interactive 3D Preview</p>
          <p className="text-sm text-slate-300 max-w-md">
            Your browser graphics context is currently unavailable. Explore high-resolution studio photos below or ask our team on WhatsApp for live video inspection.
          </p>
        </div>
      ) : (
        <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Side-Panel Occlusion, No backdrop-blur) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[min(900px,94%)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setControlsCollapsed((prev) => !prev)}
          className="mb-1.5 px-3 py-1 rounded-t-lg bg-[#0B1B3B] border border-b-0 border-[#D4AF37]/30 text-[11px] font-medium text-[#F5D061] flex items-center gap-1.5 hover:bg-[#102552] transition-colors"
        >
          {controlsCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Show 3D Controls
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide 3D Controls
            </>
          )}
        </button>

        {!controlsCollapsed && (
          <div className="w-full bg-[#091632]/95 border border-[#D4AF37]/25 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
            {/* Camera Presets */}
            <div className="flex items-center gap-1.5 flex-wrap">
              {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handlePresetClick(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    preset === key && !autoRotate
                      ? 'bg-[#D4AF37] text-[#061024]'
                      : 'bg-[#0E2046] text-slate-200 hover:bg-[#173066]'
                  }`}
                >
                  {CAMERA_PRESETS[key].label}
                </button>
              ))}
            </div>

            {/* Finish Swatches */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400">Finish</span>
              <div className="flex items-center gap-1.5">
                {FINISH_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    title={swatch.name}
                    aria-label={`Select ${swatch.name} finish`}
                    onClick={() => setFinishHex(swatch.hex)}
                    style={{ backgroundColor: swatch.hex }}
                    className={`w-5 h-5 rounded-full border transition-transform ${
                      finishHex.toLowerCase() === swatch.hex.toLowerCase()
                        ? 'border-[#F5D061] scale-115 ring-2 ring-[#D4AF37]/40'
                        : 'border-white/30 hover:scale-105'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Exploded Layer Slider & Auto-Spin */}
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <Layers className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span className="whitespace-nowrap">Explode</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={explodeAmount}
                  onChange={(e) => setExplodeAmount(parseFloat(e.target.value))}
                  className="w-20 accent-[#D4AF37] cursor-pointer"
                />
              </label>

              <button
                type="button"
                onClick={() => setAutoRotate((prev) => !prev)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  autoRotate
                    ? 'bg-[#D4AF37]/20 text-[#F5D061] border border-[#D4AF37]/40'
                    : 'bg-[#0E2046] text-slate-300 hover:text-white'
                }`}
              >
                <RotateCw className="w-3.5 h-3.5" />
                {autoRotate ? 'Spin On' : 'Spin Off'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
