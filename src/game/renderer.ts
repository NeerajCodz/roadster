import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { Entity, GameState } from './simulation';
import {
  articulateWheels,
  classifyWheels,
  computeVehicleLightState,
  createSuspensionPose,
  stepSuspensionPose,
  type SuspensionPose,
  type WheelRig,
} from './vehicle';
import {
  computeCrashCameraPose,
  computeCrashLighting,
  createCrashSimulation,
  stepCrashSimulation,
  type CrashImpact,
  type CrashSimulation,
} from './crash-physics';
import { carById, FACTORY, FINISH_PARAMS, type CarLook } from './cars';
import { buildProceduralCarModel, isProceduralModelPath } from './car-models';
import { applyRimDesignToCar } from './rim-designs';
import {
  buildGarageScene,
  computeGarageCameraPose,
  GARAGE_DIMENSIONS,
  type GarageScene,
} from './garage-scene';
import { GANTRY_LAYOUT } from './road-layout';
import { LANE_WIDTH, roadFor, type RoadModeId } from './run-settings';
import {
  createRoadGeometry,
  createGantryGeometry,
  roadMetrics,
  roadProfileKey,
  gameplayRoadCamera,
  followGameplayCamera,
  trafficRoadPose,
  ROAD_MARKING_PERIOD,
} from './road-geometry';
import { animateBarricade, createBarricade } from './barricade';
import { animateLaunchRamp, createLaunchRamp } from './ramp';
import { normalizeRampKind } from './ramp-layout';
import { rollVisualAngle } from './ramp-presentation';
import { TRAFFIC_CATALOG, TRAFFIC_PAINTS, trafficSpec } from './traffic-catalog';
import { animateTrafficVehicle, createTrafficVehicle } from './traffic-model';
import {
  createTrafficLights,
  disposeInstanceBuffers,
  disposeTrafficLights,
  updatePlayerPosition,
  updateTrafficLights,
  type TrafficLights,
} from './presentation';

const asset = (path: string) => `${import.meta.env.BASE_URL}assets/${path}`;
const PAINT_MATERIAL = /paint|body.*color|carpaint|tripo_material/i;
const RIM_MATERIAL = /^(?:WheelFace|Rim1|Rim2)$/;
const FLAME_SLOTS = 4;
/** Turntable angle that shows a front wheel to the paint-shop camera on the RIMS tab. */
const RIM_VIEW_YAW = -1.3;
const wrapAngle = (angle: number) =>
  THREE.MathUtils.euclideanModulo(angle + Math.PI, Math.PI * 2) - Math.PI;
const SCENERY_LENGTH = GANTRY_LAYOUT.repeatLength;

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 1600);
  readonly player = new THREE.Group();
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private output: OutputPass;
  private road = new THREE.Group();
  private scenery = new THREE.Group();
  private outdoorTerrain = new THREE.Group();
  private garageShowroom: GarageScene;
  private inGarage = false;
  private roadMode: string | null = null;
  private roadModes = new Map<string, { road: THREE.Group; scenery: THREE.Group }>();
  private asphalt: THREE.Texture | null = null;
  private billboardTextures = new Map<number, THREE.Texture>();
  private gantryTexture: THREE.Texture | null = null;
  private car = new THREE.Group();
  private outdoorHemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private outdoorRim: THREE.DirectionalLight;
  private sky: THREE.Mesh;
  private entityMeshes = new Map<number, THREE.Group>();
  private exhausts: THREE.Mesh[] = [];
  private nozzles: THREE.Mesh[] = [];
  private wheelRig: WheelRig = {
    frontLeft: null,
    frontRight: null,
    rearLeft: null,
    rearRight: null,
    all: [],
  };
  private paints: THREE.MeshStandardMaterial[] = [];
  private rims: THREE.MeshStandardMaterial[] = [];
  private playerBrakes: THREE.MeshStandardMaterial[] = [];
  private playerHeads: THREE.MeshStandardMaterial[] = [];
  private playerThrusterGlows: THREE.MeshStandardMaterial[] = [];
  private suspension: SuspensionPose = createSuspensionPose();
  private showroomSteer = 0;
  private brakeCoreMat!: THREE.MeshBasicMaterial;
  private brakeCoreMesh!: THREE.Mesh;
  private brakeFlareMat!: THREE.MeshBasicMaterial;
  private brakeFlareMesh!: THREE.Mesh;
  private brakeRoadMat!: THREE.MeshBasicMaterial;
  private brakePointLight!: THREE.PointLight;
  private headlightBeamMat!: THREE.MeshBasicMaterial;
  private headlightBeams!: THREE.Group;
  private turnLeftGroup!: THREE.Group;
  private turnRightGroup!: THREE.Group;
  private activeWingRoot!: THREE.Group;
  private activeWingBlade!: THREE.Group;
  private activeWingBrakeMat!: THREE.MeshStandardMaterial;
  private activeWingStruts: THREE.Mesh[] = [];
  private tireBumpTexture: THREE.Texture | null = null;
  private crashSim: CrashSimulation | null = null;
  private crashGroup!: THREE.Group;
  private crashShockwave!: THREE.Mesh;
  private crashShockwaveMat!: THREE.MeshBasicMaterial;
  private crashEmberSprite!: THREE.Sprite;
  private crashFlashLight!: THREE.PointLight;
  private crashPaintMat!: THREE.MeshPhysicalMaterial;
  private crashDebrisMeshes: THREE.Object3D[] = [];
  private crashSparkMeshes: THREE.Mesh[] = [];
  private crashSmokeSprites: THREE.Sprite[] = [];
  private crashTextures: THREE.Texture[] = [];
  private crashTempTarget = new THREE.Vector3();
  private shadow: THREE.Mesh;
  private shield: THREE.Mesh;
  private streaks: THREE.LineSegments;
  private quality: 'high' | 'performance' = 'high';
  readonly isSoftwareGl: boolean;
  private afterDrawTimer = 0;
  private elapsed = 0;
  private lastStatus = 'menu';
  private disposed = false;
  private modelRequest = 0;
  private loadedModel = '';
  private look: CarLook = { ...carById('roadster').look };
  /** Showroom turntable angle and spin from pointer drags; reset when a run starts. */
  private menuYaw = 0;
  private menuYawVelocity = 0;
  private menuDragging = false;
  /** The paint shop's RIMS tab pulls the camera in toward the wheels. */
  private showroomFocus: 'car' | 'wheels' = 'car';
  private reducedMotion =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
  private modelCache = new Map<string, THREE.Group>();
  private modelLoads = new Map<string, Promise<THREE.Group | null>>();
  private trafficTemplates = new Map<number, THREE.Group>();
  private entityTemplates = new Map<string, THREE.Group>();
  private entityPools = new Map<string, THREE.Group[]>();
  private trafficLights = new Map<THREE.Group, TrafficLights>();
  private ownedRoots = new Set<THREE.Object3D>();
  private textures = new Set<THREE.Texture>();
  private environmentTarget: THREE.WebGLRenderTarget | null = null;
  private studioEnvTarget: THREE.WebGLRenderTarget | null = null;
  private environmentGenerator: THREE.PMREMGenerator | null = null;
  private targetCamera = new THREE.Vector3();
  private targetAim = new THREE.Vector3();
  private entityIds = new Set<number>();
  private fogDay = new THREE.Color('#927b94');
  private fogNight = new THREE.Color('#302a54');
  private outdoorFog: THREE.Fog;
  private garageFog = new THREE.Fog('#0c1016', 28, 65);
  private garageBg = new THREE.Color('#0c1016');
  private showroomDrawerOpen = false;
  onModelLoaded?: (name: string) => void;
  onModelError?: (name: string) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const gpu = [
        String(probe.getParameter(probe.RENDERER) ?? ''),
        ext ? String(probe.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '') : '',
      ].join(' ');
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.6),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.outdoorFog = new THREE.Fog(this.fogDay, 140, 700);
    this.scene.fog = this.outdoorFog;
    this.outdoorHemi = new THREE.HemisphereLight('#c0a0de', '#554132', 1.05);
    this.scene.add(this.outdoorHemi);
    this.sun = new THREE.DirectionalLight('#ffb674', 2.6);
    this.sun.position.set(-50, 45, -100);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, {
      left: -24,
      right: 24,
      top: 40,
      bottom: -28,
      near: 1,
      far: 240,
    });
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun, this.sun.target);
    this.outdoorRim = new THREE.DirectionalLight('#c7d4ff', 1.1);
    this.outdoorRim.position.set(8, 10, 15);
    this.scene.add(this.outdoorRim);
    const pmrem = (this.environmentGenerator = new THREE.PMREMGenerator(this.renderer));
    const room = new RoomEnvironment();
    this.studioEnvTarget = pmrem.fromScene(room, 0.04);
    this.environmentTarget = this.studioEnvTarget;
    this.scene.environment = this.studioEnvTarget.texture;
    room.dispose();
    if (this.isSoftwareGl) {
      pmrem.dispose();
      this.environmentGenerator = null;
    } else {
      new HDRLoader().load(
        asset('venice_sunset_1k.hdr'),
        (hdr) => {
          if (!this.disposed) {
            const target = pmrem.fromEquirectangular(hdr);
            if (this.environmentTarget && this.environmentTarget !== this.studioEnvTarget) {
              this.environmentTarget.dispose();
            }
            this.environmentTarget = target;
            if (!this.inGarage) {
              this.scene.environment = target.texture;
              this.scene.environmentIntensity = 0.95;
            }
          }
          hdr.dispose();
          if (this.environmentGenerator === pmrem) {
            pmrem.dispose();
            this.environmentGenerator = null;
          }
        },
        undefined,
        () => {
          if (this.environmentGenerator === pmrem) {
            pmrem.dispose();
            this.environmentGenerator = null;
          }
        },
      );
    }

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(1200, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: { night: { value: 0 } },
        vertexShader:
          'varying vec3 vWorld; void main(){vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader: `varying vec3 vWorld; uniform float night;
        void main(){vec3 d=normalize(vWorld);float h=max(d.y,0.);
        vec3 horizon=mix(vec3(.64,.24,.13),vec3(.08,.025,.13),night);
        vec3 middle=mix(vec3(.31,.105,.24),vec3(.055,.018,.14),night);
        vec3 zenith=mix(vec3(.06,.06,.18),vec3(.008,.012,.04),night);
        vec3 c=mix(horizon,middle,smoothstep(0.,.18,h));
        c=mix(c,zenith,smoothstep(.15,.85,h));
        float sun=pow(max(dot(d,normalize(vec3(-.28,.12,-1.))),0.),600.);
        c+=vec3(1.,.50,.22)*sun*(1.-night)*1.8;
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
      }),
    );
    this.scene.add(this.sky);
    this.scene.add(this.outdoorTerrain);
    this.buildTerrain();
    this.setRoadMode('normal');
    this.garageShowroom = buildGarageScene();
    this.garageShowroom.root.visible = false;
    this.scene.add(this.garageShowroom.root);
    this.ownedRoots.add(this.garageShowroom.root);
    for (const tex of this.garageShowroom.textures) this.textures.add(tex);
    this.car = this.makeTraffic(0, '#d7ed65');
    this.car.scale.setScalar(1.08);
    this.ownedRoots.add(this.car);
    this.player.add(this.car);
    this.player.add(this.buildThrusters());
    this.player.add(this.buildPlayerEffects());
    this.scene.add(this.player);
    this.shadow = this.createShadow();
    this.scene.add(this.shadow);
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(3.1, 24, 16),
      new THREE.MeshBasicMaterial({
        color: '#b8f1cb',
        transparent: true,
        opacity: 0.09,
        wireframe: true,
        depthWrite: false,
      }),
    );
    this.shield.visible = false;
    this.player.add(this.shield);
    this.streaks = this.createStreaks();
    this.scene.add(this.streaks);
    this.crashGroup = this.buildCrashEffects();
    this.crashGroup.visible = false;
    this.scene.add(this.crashGroup);
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1280, 720), 0.28, 0.5, 1.4);
    this.composer.addPass(this.bloom);
    this.output = new OutputPass();
    this.composer.addPass(this.output);
    this.resize();
    this.camera.position.set(5.5, 2.4, 6.2);
    this.camera.lookAt(-3.8, 0.65, -0.3);
  }

  async loadCar(path: string) {
    if (this.disposed) return;
    const request = ++this.modelRequest;
    if (this.loadedModel === path) {
      this.onModelLoaded?.(path);
      return;
    }
    try {
      let model = this.modelCache.get(path);
      if (!model) {
        let pending = this.modelLoads.get(path);
        if (!pending) {
          pending = this.loadPlayerModel(path);
          this.modelLoads.set(path, pending);
          void pending.finally(() => this.modelLoads.delete(path));
        }
        model = (await pending) ?? undefined;
      }
      if (this.disposed || request !== this.modelRequest) return;
      if (!model) {
        this.onModelError?.(path);
        return;
      }
      this.player.remove(this.car);
      this.car = model;
      this.wheelRig = classifyWheels(this.car);
      const paintMaterials = new Set<THREE.MeshStandardMaterial>();
      const rimMaterials = new Set<THREE.MeshStandardMaterial>();
      const brakeMaterials = new Set<THREE.MeshStandardMaterial>();
      const headMaterials = new Set<THREE.MeshStandardMaterial>();
      const thrusterMaterials = new Set<THREE.MeshStandardMaterial>();
      this.car.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const mats = Array.isArray(object.material) ? object.material : [object.material];
        for (const mat of mats) {
          if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
          if (PAINT_MATERIAL.test(mat.name)) paintMaterials.add(mat);
          else if (RIM_MATERIAL.test(mat.name)) rimMaterials.add(mat);
          if (/brake/i.test(mat.name)) brakeMaterials.add(mat);
          if (/headlight/i.test(mat.name)) headMaterials.add(mat);
          if (/thrusterglow/i.test(mat.name)) thrusterMaterials.add(mat);
        }
      });
      this.paints = [...paintMaterials];
      this.rims = [...rimMaterials];
      this.playerBrakes = [...brakeMaterials];
      this.playerHeads = [...headMaterials];
      this.playerThrusterGlows = [...thrusterMaterials];
      // Show the sculpted active carbon rear aero wing on models with the Roadster deck profile.
      this.activeWingRoot.visible = path.includes('roadster.glb');
      this.applyLook();
      this.layoutThrusters(model.userData.thrusters as THREE.Vector3[] | undefined);
      this.player.add(this.car);
      this.loadedModel = path;
      this.onModelLoaded?.(path);
    } catch (error) {
      if (!this.disposed)
        console.warn('Using built-in vehicle; detailed model unavailable.', error);
    }
  }

  private async loadPlayerModel(path: string): Promise<THREE.Group | null> {
    try {
      let sourceScene: THREE.Object3D | null = null;
      if (isProceduralModelPath(path)) {
        sourceScene = buildProceduralCarModel(path);
        if (!sourceScene) return null;
      } else {
        const gltf = await new GLTFLoader().loadAsync(asset(path));
        if (this.disposed) {
          this.disposeObjects([gltf.scene]);
          return null;
        }
        sourceScene = gltf.scene;
      }
      const model = new THREE.Group();
      const oriented = new THREE.Group();
      oriented.rotation.y = Math.PI;
      oriented.add(sourceScene);
      oriented.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(oriented, true);
      const size = bounds.getSize(new THREE.Vector3());
      if (!Number.isFinite(size.z) || size.z <= 0) {
        this.disposeObjects([sourceScene]);
        return null;
      }
      const scale = 4.3 / size.z;
      const center = bounds.getCenter(new THREE.Vector3());
      oriented.scale.setScalar(scale);
      oriented.position.set(-center.x * scale, -bounds.min.y * scale + 0.03, -center.z * scale);
      model.add(oriented);
      model.userData.bounds = { width: size.x * scale, height: size.y * scale, length: 4.3 };
      // Models that carry their own thrusters mark each nozzle exit; flames attach there.
      model.updateMatrixWorld(true);
      const thrusters: THREE.Vector3[] = [];
      for (let i = 0; i < FLAME_SLOTS; i++) {
        const mount = sourceScene.getObjectByName(`ThrusterMount${i}`);
        if (mount) thrusters.push(mount.getWorldPosition(new THREE.Vector3()));
      }
      if (thrusters.length) model.userData.thrusters = thrusters;
      sourceScene.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.castShadow = true;
        object.receiveShadow = true;
        const mats = Array.isArray(object.material) ? object.material : [object.material];
        for (const mat of mats) {
          if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
          if (/tripo_material/i.test(mat.name)) {
            mat.color.set('#ffffff');
            mat.metalness = Math.min(0.6, mat.metalness);
            mat.normalScale.set(0.3, 0.3);
            mat.envMapIntensity = 1.5;
          } else if (/paint/i.test(mat.name) && mat.name !== 'CarPaint') {
            mat.metalness = 0.8;
            mat.roughness = 0.24;
            mat.envMapIntensity = 1.25;
          } else if (mat.name === 'CarPaint') {
            mat.envMapIntensity = 1.45;
            if (mat instanceof THREE.MeshPhysicalMaterial) {
              mat.clearcoat = 1;
              mat.clearcoatRoughness = 0.06;
            }
          } else if (/^tire$/i.test(mat.name)) {
            // Subtle micro-grain rubber texture so tyres read as real vulcanised rubber.
            mat.roughness = 0.88;
            mat.metalness = 0;
            mat.bumpMap = this.createTireBumpTexture();
            mat.bumpScale = 0.016;
          } else if (/^caliper$/i.test(mat.name)) {
            // Anodised performance crimson brake calipers gleaming through the alloy spokes.
            mat.color.set('#dc241c');
            mat.emissive.set('#3a0604');
            mat.emissiveIntensity = 0.25;
            mat.metalness = 0.65;
            mat.roughness = 0.24;
            mat.envMapIntensity = 1.4;
          } else if (/^(?:wheelspoke|wheelface|chrome)$/i.test(mat.name)) {
            mat.envMapIntensity = 1.6;
          } else if (/^glass$/i.test(mat.name)) {
            mat.color.set('#0e1720');
            mat.roughness = 0.05;
            mat.metalness = 0.14;
            mat.envMapIntensity = 1.65;
          }
          // Remember the authored finish so the paint shop can always restore it.
          if (PAINT_MATERIAL.test(mat.name) || RIM_MATERIAL.test(mat.name)) {
            const physical = mat as THREE.MeshPhysicalMaterial;
            mat.userData.factory = {
              color: mat.color.clone(),
              metalness: mat.metalness,
              roughness: mat.roughness,
              clearcoat: physical.clearcoat ?? 0,
              clearcoatRoughness: physical.clearcoatRoughness ?? 0,
            };
          }
          if (mat.map) {
            mat.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
            if (isProceduralModelPath(path)) this.textures.add(mat.map);
          }
          if (/license/i.test(mat.name)) {
            if (mat.map) this.textures.add(mat.map);
            mat.map = null;
            mat.color.set('#181b18');
            mat.needsUpdate = true;
          }
          // Tune all brake light materials to crisp deep crimson emissive ready for dynamic braking.
          if (/brake/i.test(mat.name)) {
            mat.emissive.set('#ff1c0e');
            mat.emissiveIntensity = mat.name === 'BrakeLight' ? 1.8 : 2;
          }
        }
      });
      this.modelCache.set(path, model);
      this.ownedRoots.add(model);
      return model;
    } catch (error) {
      if (!this.disposed) console.warn('Vehicle asset could not be loaded.', error);
      return null;
    }
  }

  /** Paint shop: body colour, finish and rim colour for the current (and any later) car. */
  setLook(look: CarLook) {
    this.look = { ...look };
    this.applyLook();
  }

  private applyLook() {
    const { body, finish, rim, rimDesign } = this.look;
    for (const mat of this.paints) {
      const factory = mat.userData.factory;
      if (!factory) continue;
      const params = finish === 'factory' ? factory : FINISH_PARAMS[finish];
      if (body === FACTORY) mat.color.copy(factory.color);
      else mat.color.set(body);
      mat.metalness = params.metalness;
      mat.roughness = params.roughness;
      if (mat instanceof THREE.MeshPhysicalMaterial) {
        mat.clearcoat = params.clearcoat;
        mat.clearcoatRoughness = params.clearcoatRoughness;
      }
    }
    for (const mat of this.rims) {
      const factory = mat.userData.factory;
      if (!factory) continue;
      if (rim === FACTORY) mat.color.copy(factory.color);
      else mat.color.set(rim);
    }
    applyRimDesignToCar(this.car, rimDesign ?? 'stock', this.rims[0] ?? null);
  }

  /** Showroom turntable: drag deltas in radians, with a release fling. */
  dragMenuYaw(delta: number) {
    this.menuDragging = true;
    this.menuYaw += delta;
    this.menuYawVelocity = THREE.MathUtils.clamp(delta * 60, -6, 6);
  }
  releaseMenuYaw() {
    this.menuDragging = false;
  }
  setShowroomFocus(focus: 'car' | 'wheels', drawerOpen = focus === 'wheels') {
    this.showroomFocus = focus;
    this.showroomDrawerOpen = drawerOpen;
  }

  /** Point the flames at the model's own thruster mounts, or at the generic nozzles. */
  private layoutThrusters(mounts: THREE.Vector3[] | undefined) {
    for (const nozzle of this.nozzles) nozzle.visible = !mounts;
    this.exhausts.forEach((flame, i) => {
      const base = flame.userData.base as THREE.Vector3;
      // Cold-gas thrusters vent a pale blue plume; the generic nozzles keep the electric green.
      (flame.material as THREE.MeshBasicMaterial).color.set(mounts ? '#cfe6ff' : '#d5f4a0');
      if (mounts) {
        flame.userData.enabled = i < mounts.length;
        if (i < mounts.length) base.copy(mounts[i]);
        flame.userData.radius = 0.32;
      } else {
        flame.userData.enabled = i < 2;
        base.set(i === 0 ? -0.7 : 0.7, 0.4, 2.25);
        flame.userData.radius = 1;
      }
    });
  }
  /** Waits for software-WebGL rasterization to finish before scheduling the next frame. */
  afterDraw(cb: () => void) {
    if (this.disposed) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      this.afterDrawTimer = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.afterDrawTimer = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.afterDrawTimer = window.setTimeout(cb, 80);
      }
    };
    this.afterDrawTimer = window.setTimeout(poll, 5);
  }
  setQuality(quality: 'high' | 'performance') {
    this.quality = quality;
    if (this.disposed) return;
    const high = quality === 'high' && !this.isSoftwareGl;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, high ? 1.6 : 1));
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.renderer.shadowMap.enabled = high;
    this.bloom.enabled = high;
    this.resize();
  }
  resize() {
    if (this.disposed) return;
    const width = Math.max(1, window.innerWidth),
      height = Math.max(1, window.innerHeight);
    this.renderer.setSize(width, height);
    this.composer?.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (this.elapsed > 0) {
      if (this.quality === 'high' && !this.isSoftwareGl) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
    }
  }

  getCrashTelemetry() {
    const cs = this.crashSim;
    return {
      phase: cs?.phase ?? '',
      bounces: cs?.bounces ?? 0,
      bounceEvents: cs?.bounceEvents ?? 0,
      realTime: cs?.realTime ?? 0,
      readyForResults: Boolean(cs && (cs.phase === 'settled' || cs.realTime >= 2.35)),
    };
  }

  private resetCrashEffects() {
    if (!this.crashSim) return;
    this.crashSim = null;
    this.crashGroup.visible = false;
    this.crashFlashLight.intensity = 0;
    this.camera.up.set(0, 1, 0);
    this.player.rotation.order = 'XYZ';
    // Restore car chassis deformation and any detached front wheel hub.
    const baseScale = this.loadedModel ? 1 : 1.08;
    this.car.scale.setScalar(baseScale);
    this.car.position.set(0, 0, 0);
    this.car.rotation.set(0, 0, 0);
    for (const wheel of this.wheelRig.all) wheel.visible = true;
  }

  update(state: GameState, dt: number, garage = false, crashAssetsReady = true) {
    if (this.disposed) return;
    dt = Number.isFinite(dt) ? THREE.MathUtils.clamp(dt, 0, 0.1) : 0;
    this.elapsed += dt;
    const menu = state.status === 'menu';
    const moving = state.status === 'playing';
    const crashed = state.status === 'crashed';
    const wasInGarage = this.inGarage;
    const inGarage = menu && garage;
    this.inGarage = inGarage;
    if (!crashed && this.crashSim) this.resetCrashEffects();
    this.setRoadMode(state.options?.mode ?? 'normal', state.options?.laneCount);
    const travel = menu ? this.elapsed * 2 : state.distance;
    const roadOffset = travel % ROAD_MARKING_PERIOD;
    this.road.position.z = roadOffset;
    this.scenery.position.z = travel % SCENERY_LENGTH;
    const night = menu ? 0 : Math.pow(Math.sin((state.distance / 4400) * Math.PI), 2) * 0.8;

    // Cleanly switch between the indoor 3D architectural Garage and the outdoor Pacific Coast Highway.
    this.garageShowroom.root.visible = inGarage;
    this.sky.visible = !inGarage;
    this.outdoorTerrain.visible = !inGarage;
    this.road.visible = !inGarage;
    this.scenery.visible = !inGarage;
    this.outdoorHemi.visible = !inGarage;
    this.sun.visible = !inGarage;
    this.outdoorRim.visible = !inGarage;
    this.scene.background = inGarage ? this.garageBg : null;
    this.scene.fog = inGarage ? this.garageFog : this.outdoorFog;
    const desiredEnv = inGarage ? this.studioEnvTarget : this.environmentTarget;
    if (desiredEnv && this.scene.environment !== desiredEnv.texture) {
      this.scene.environment = desiredEnv.texture;
    }
    if (inGarage) {
      this.garageShowroom.animate(this.elapsed);
      this.scene.environmentIntensity = 0.58;
      this.renderer.toneMappingExposure = 0.92;
      // Keep hardware post-process bloom surgical inside the studio so chrome/metallic paint & turntable never wash out
      this.bloom.strength = 0.04;
      this.bloom.radius = 0.2;
      this.bloom.threshold = 2.6;
    } else {
      (this.sky.material as THREE.ShaderMaterial).uniforms.night.value = night;
      this.sun.intensity = 2.6 - night * 1.7;
      this.scene.environmentIntensity = 0.95 - night * 0.35;
      this.renderer.toneMappingExposure = 1;
      this.bloom.strength = 0.28;
      this.bloom.radius = 0.5;
      this.bloom.threshold = 1.4;
      this.outdoorFog.color.copy(this.fogDay).lerp(this.fogNight, night);
    }

    if (crashed) {
      // If impact happened before background preload finished, hold an active live frame
      // with subtle impact flash/vibration while the themed crash loader finishes remaining stages.
      if (!this.crashSim && !crashAssetsReady) {
        this.crashFlashLight.intensity = 4 + Math.sin(this.elapsed * 32) * 2;
        this.crashFlashLight.position.set(state.x, Math.max(0.7, state.y + 0.6), -0.8);
        this.syncEntities(state.entities, 0, state.time);
        this.lastStatus = state.status;
        if (this.quality === 'high' && !this.isSoftwareGl) this.composer.render();
        else this.renderer.render(this.scene, this.camera);
        return;
      }
      if (!this.crashSim) {
        const metrics = roadMetrics(state.options?.mode ?? 'normal', state.options?.laneCount);
        const fallbackImpact: CrashImpact = {
          kind: 'traffic',
          entityId: null,
          lateralOffset: 0.5,
          impactSpeed: Math.max(30, state.speed),
          playerX: state.x,
          playerY: state.y,
          playerVy: state.vy,
          obstacleX: state.x - 0.5,
          obstacleY: 0,
          obstacleZ: -1.8,
          oncoming: false,
        };
        this.crashSim = createCrashSimulation(
          state.crash ?? fallbackImpact,
          metrics.guardrailX,
          (state.seed ^ Math.round(state.distance * 17)) >>> 0,
        );
        // Match flying body-panel paint shards to the player's current car paint.
        const bodyPaint = this.paints[0]?.color;
        if (bodyPaint) this.crashPaintMat.color.copy(bodyPaint);
        else this.crashPaintMat.color.set('#e8ebe6');
        // Detach the struck front wheel from the car mesh when thrown off by impact.
        if (this.crashSim.detachedWheel === 'WheelFrontL' && this.wheelRig.frontLeft) {
          this.wheelRig.frontLeft.visible = false;
        } else if (this.crashSim.detachedWheel === 'WheelFrontR' && this.wheelRig.frontRight) {
          this.wheelRig.frontRight.visible = false;
        }
        this.crashGroup.visible = true;
      }
      stepCrashSimulation(this.crashSim, dt);
      const cs = this.crashSim;
      this.player.position.set(cs.pos.x, cs.pos.y, cs.pos.z);
      this.player.rotation.order = 'YXZ';
      this.player.rotation.set(cs.rot.x, cs.rot.y, cs.rot.z);
      // Subtle authentic front-end crumple compression and corner skew.
      const baseScale = this.loadedModel ? 1 : 1.08;
      this.car.scale.set(
        baseScale * (1 + cs.crumple * 0.045),
        baseScale * (1 - cs.crumple * 0.055),
        baseScale * (1 - cs.crumple * 0.1),
      );
      this.car.rotation.z = cs.impactSide * cs.crumple * 0.045;
      this.car.rotation.x = -cs.crumple * 0.035;

      // Damaged electricals: urgent blinking hazard flashers, sputtering lamps, and impact flash.
      const crashLight = computeCrashLighting(cs);
      for (const mat of this.playerBrakes) mat.emissiveIntensity = crashLight.brakeIntensity;
      for (const mat of this.playerHeads) mat.emissiveIntensity = crashLight.headlightIntensity;
      for (const mat of this.playerThrusterGlows) mat.emissiveIntensity = 0;
      for (const flame of this.exhausts) flame.visible = false;
      this.brakeCoreMesh.visible = crashLight.brakeIntensity > 3;
      this.brakeCoreMat.opacity = crashLight.brakeIntensity > 3 ? 0.72 : 0;
      this.brakeFlareMesh.visible = crashLight.brakeIntensity > 1.5;
      this.brakeFlareMat.opacity = crashLight.hazardsOn ? 0.48 : 0.18;
      this.brakeRoadMat.opacity = 0;
      this.brakePointLight.intensity = crashLight.hazardsOn ? 1.8 : 0.3;
      this.headlightBeams.visible = false;
      this.turnLeftGroup.visible = crashLight.hazardsOn;
      this.turnRightGroup.visible = crashLight.hazardsOn;
      if (this.activeWingRoot.visible) {
        this.activeWingBlade.visible = true;
        this.activeWingBlade.position.y = 0.99;
        this.activeWingBlade.rotation.x = -0.35;
        this.activeWingBlade.rotation.z = cs.impactSide * 0.12;
        this.activeWingBrakeMat.emissiveIntensity = crashLight.hazardsOn ? 4.5 : 0.2;
      }

      this.syncCrashVisuals(cs, crashLight);
      this.shadow.position.set(cs.pos.x, 0.018, cs.pos.z);
      const shadowScale = 1 + Math.max(0, cs.pos.y) * 0.1;
      this.shadow.scale.set(shadowScale, shadowScale, 1);
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0.12,
        0.78 - Math.max(0, cs.pos.y) * 0.08,
      );
      this.shield.visible = false;
      this.streaks.visible = false;

      // Cinematic orbiting crash camera with damped trauma shake and Dutch tilt.
      const camPose = computeCrashCameraPose(cs, this.camera.aspect);
      const camEase = cs.realTime < 0.08 ? 1 : 1 - Math.exp(-dt * 12);
      this.camera.position.lerp(
        this.targetCamera.set(camPose.position.x, camPose.position.y, camPose.position.z),
        camEase,
      );
      this.camera.up.set(Math.sin(camPose.roll), Math.cos(camPose.roll), 0);
      this.camera.lookAt(camPose.lookAt.x, camPose.lookAt.y, camPose.lookAt.z);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, camPose.fov, Math.min(1, dt * 8));
      this.camera.updateProjectionMatrix();
      this.syncEntities(state.entities, dt, state.time);
      this.lastStatus = state.status;
      if (this.quality === 'high' && !this.isSoftwareGl) this.composer.render();
      else this.renderer.render(this.scene, this.camera);
      return;
    }

    this.camera.up.set(0, 1, 0);
    this.player.rotation.order = 'XYZ';
    if (this.activeWingBlade) this.activeWingBlade.rotation.z = 0;
    updatePlayerPosition(this.player.position, state, dt);
    this.suspension = stepSuspensionPose(
      this.suspension,
      {
        menu,
        braking: state.braking,
        boosting: state.boosting,
        steer: state.steer,
        speed: state.speed,
        y: state.y,
        vy: state.vy,
        time: this.elapsed,
      },
      dt,
    );
    if (moving) this.player.position.y += this.suspension.heave;
    const rollAngle = rollVisualAngle(state.rollDirection, state.roll, state.rollDuration);
    const lean = menu
      ? 0
      : THREE.MathUtils.clamp((state.lane * LANE_WIDTH - state.x) * -0.065, -0.18, 0.18);
    this.player.rotation.z =
      rollAngle + lean + (menu ? 0 : state.rampBank + this.suspension.roll);
    this.player.rotation.x = menu
      ? 0
      : state.rampPitch +
        THREE.MathUtils.clamp(-state.vy * 0.014, -0.12, 0.2) +
        this.suspension.pitch;
    if (menu) {
      // Drag to spin the car; it coasts, then the garage turntable takes over.
      if (!this.menuDragging) {
        this.menuYaw += this.menuYawVelocity * dt;
        this.menuYawVelocity *= Math.exp(-dt * 2.5);
        const settled = Math.abs(this.menuYawVelocity) < 0.3;
        if (garage && this.showroomFocus === 'wheels' && settled) {
          // RIMS: park the car front three-quarter on to the paint-shop camera so a wheel faces it.
          const offset = wrapAngle(RIM_VIEW_YAW - this.menuYaw);
          this.menuYaw += offset * (1 - Math.exp(-dt * 3));
        } else if (garage && settled && !this.reducedMotion?.matches) this.menuYaw += dt * 0.22;
      }
    } else if (this.menuYaw !== 0) {
      // Unwind the turntable over a few frames rather than snapping the car round.
      const unwound = wrapAngle(this.menuYaw) * Math.exp(-dt * 6);
      this.menuYaw = Math.abs(unwound) < 1e-3 ? 0 : unwound;
      this.menuYawVelocity = 0;
    }
    this.player.rotation.y = menu
      ? 0.12 + this.menuYaw
      : THREE.MathUtils.clamp((state.lane * LANE_WIDTH - state.x) * -0.04, -0.12, 0.12) +
        this.menuYaw;
    if (state.status === 'crashed') {
      this.player.rotation.z += Math.sin(this.elapsed * 7) * 0.08;
    }
    const fly = !menu && (state.y > 0.5 || state.boosting);
    for (let i = 0; i < this.exhausts.length; i++) {
      const flame = this.exhausts[i];
      const base = flame.userData.base as THREE.Vector3;
      const radius = flame.userData.radius as number;
      flame.visible = fly && flame.userData.enabled === true;
      const length = (fly ? 1.7 : 0.15) * (0.85 + Math.sin(this.elapsed * 50 + i) * 0.15);
      flame.scale.set(radius, length, radius);
      flame.position.set(base.x, base.y, base.z + 0.85 * length);
      (flame.material as THREE.MeshBasicMaterial).opacity = fly ? 0.8 : 0.35;
    }
    // Articulate front-wheel Ackermann steering, rolling spin, and airborne wheel droop.
    const showroomTargetSteer = menu && garage && this.showroomFocus === 'wheels' ? 0.78 : 0;
    this.showroomSteer +=
      (showroomTargetSteer - this.showroomSteer) * (1 - Math.exp(-dt * 6));
    if (moving) {
      articulateWheels(this.wheelRig, dt * state.speed, state.steer, this.suspension.droop);
    } else if (menu) {
      articulateWheels(this.wheelRig, 0, this.showroomSteer, 0);
    }

    // Dynamic vehicle lighting: brake flare, crimson road bounce, turn signals, headlights & aero wing.
    const lightState = computeVehicleLightState({
      menu,
      braking: state.braking,
      boosting: state.boosting,
      rocket: state.rocket > 0,
      steer: state.steer,
      night,
      time: this.elapsed,
    });
    for (const mat of this.playerBrakes) mat.emissiveIntensity = lightState.brakeIntensity;
    for (const mat of this.playerHeads) mat.emissiveIntensity = lightState.headlightIntensity;
    for (const mat of this.playerThrusterGlows)
      mat.emissiveIntensity = lightState.thrusterGlowIntensity;
    const activeBrake = !menu && state.braking;
    this.brakeCoreMesh.visible = activeBrake;
    this.brakeCoreMat.opacity = activeBrake ? 0.96 : 0;
    this.brakeFlareMesh.visible = !menu && lightState.brakeGlowOpacity > 0.04;
    this.brakeFlareMat.opacity = lightState.brakeGlowOpacity;
    const flareScale = activeBrake ? 1.55 : 0.65;
    this.brakeFlareMesh.scale.set(flareScale, flareScale, 1);
    this.brakeRoadMat.opacity = !menu && state.y < 0.8 ? lightState.brakeGlowOpacity * 0.95 : 0;
    this.brakePointLight.intensity = menu ? 0 : lightState.brakeLightPower;
    if (inGarage) {
      // Plant the car cleanly on top of the motorized 3D Garage turntable deck.
      this.player.position.set(0, GARAGE_DIMENSIONS.turntableHeight, 0);
      this.garageShowroom.turntableSpinGroup.rotation.y = this.player.rotation.y;
    }
    this.headlightBeamMat.opacity =
      !inGarage && state.y < 1.2 ? lightState.headlightBeamOpacity : 0;
    this.headlightBeams.visible = this.headlightBeamMat.opacity > 0.02;
    this.turnLeftGroup.visible = lightState.leftSignal;
    this.turnRightGroup.visible = lightState.rightSignal;

    // Active carbon rear aero spoiler / airbrake deployment (stowed cleanly at normal cruise).
    if (this.activeWingRoot.visible) {
      const lift = this.suspension.wingDeploy * 0.16;
      const deployed = lift > 0.014;
      this.activeWingBlade.visible = deployed;
      this.activeWingBlade.position.y = 0.925 + lift;
      // Negative X lifts the trailing edge (+Z) upward into the airflow as an active airbrake.
      this.activeWingBlade.rotation.x = -0.05 - this.suspension.wingTilt * 0.56;
      this.activeWingBrakeMat.emissiveIntensity = activeBrake ? 8.5 : 0.25;
      for (const strut of this.activeWingStruts) {
        strut.visible = deployed;
        strut.scale.y = Math.max(0.1, lift / 0.16);
        strut.position.y = 0.905 + lift * 0.48;
      }
    }

    const groundShadowY = inGarage ? GARAGE_DIMENSIONS.turntableHeight + 0.008 : 0.018;
    this.shadow.position.set(this.player.position.x, groundShadowY, 0);
    const shadowScale = 1 + state.y * 0.07;
    this.shadow.scale.set(shadowScale, shadowScale, 1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.1,
      (inGarage ? 0.68 : 0.84) - state.y * 0.045,
    );
    this.shield.visible = state.shield > 0;
    this.shield.rotation.y += dt;
    if (menu) {
      const portrait = this.camera.aspect < 0.8;
      const wheels = inGarage && this.showroomFocus === 'wheels';
      let target: THREE.Vector3;
      let aimX: number;
      let aimY: number;
      let aimZ: number;
      let desiredFov = 48;
      if (inGarage) {
        const gPose = computeGarageCameraPose(
          this.camera.aspect,
          wheels,
          this.showroomDrawerOpen,
        );
        target = this.targetCamera.copy(gPose.position);
        aimX = gPose.aimX;
        aimY = gPose.aimY;
        aimZ = gPose.aimZ;
        desiredFov = gPose.fov;
      } else {
        target = this.targetCamera.set(5.5, 2.4, 6.2);
        target.multiplyScalar(THREE.MathUtils.clamp(1.6 / this.camera.aspect, 1, 1.25));
        if (portrait) target.set(6.8, 4.2, 11.4);
        aimX = portrait ? 0 : -3.8;
        aimY = portrait ? 1.9 : 0.65;
        aimZ = portrait ? 0 : -0.3;
      }
      // Crisp studio camera cut when switching between outdoor highway and indoor 3D garage;
      // smooth orbital dolly inside the garage (e.g. toggling BODY <-> RIMS).
      const pos = this.camera.position;
      const cut = inGarage !== wasInGarage;
      const ease = cut ? 1 : 1 - Math.exp(-dt * (inGarage ? 4.2 : 2.5));
      const base = Math.atan2(target.x, target.z);
      let angle = Math.atan2(pos.x, pos.z);
      const goal = base + (inGarage ? 2.35 : 0);
      angle = cut
        ? goal
        : angle +
          (THREE.MathUtils.euclideanModulo(goal - angle + Math.PI, Math.PI * 2) - Math.PI) * ease;
      const radius = THREE.MathUtils.lerp(
        Math.hypot(pos.x, pos.z),
        Math.hypot(target.x, target.z),
        ease,
      );
      pos.set(
        Math.sin(angle) * radius,
        THREE.MathUtils.lerp(pos.y, target.y, ease),
        Math.cos(angle) * radius,
      );
      const turn = angle - base;
      this.camera.lookAt(
        aimX * Math.cos(turn) + aimZ * Math.sin(turn),
        aimY,
        aimZ * Math.cos(turn) - aimX * Math.sin(turn),
      );
      this.camera.fov = desiredFov;
    } else {
      const height = state.y;
      const pose = gameplayRoadCamera(
        state.x,
        height,
        this.camera.aspect,
        state.boosting,
        this.targetCamera,
        this.targetAim,
      );
      const target = pose.position;
      // Gently peek outside the turn so the steered front tyre and flank dynamics read clearly.
      target.x -= state.steer * 0.65;
      const pos = this.camera.position;
      const ease = 1 - Math.exp(-dt * (this.lastStatus === 'menu' ? 3.5 : 5));
      if (pos.z < 2) {
        // Leaving the paint shop's front view: swing round the car instead of through it.
        const angle = Math.atan2(pos.x, pos.z);
        const goal = Math.atan2(target.x, target.z);
        const next =
          angle +
          (THREE.MathUtils.euclideanModulo(goal - angle + Math.PI, Math.PI * 2) - Math.PI) * ease;
        const radius = THREE.MathUtils.lerp(
          Math.hypot(pos.x, pos.z),
          Math.hypot(target.x, target.z),
          ease,
        );
        pos.set(
          Math.sin(next) * radius,
          THREE.MathUtils.lerp(pos.y, target.y, ease),
          Math.cos(next) * radius,
        );
      } else followGameplayCamera(pos, target, this.camera.aspect, ease);
      // Watch the car while the camera is still swinging round from in front of it, then hand
      // over to the usual look down the road once it is behind (pos.z is about 10.5 in play).
      const behind = THREE.MathUtils.smoothstep(pos.z, -2, 8);
      this.camera.lookAt(
        THREE.MathUtils.lerp(state.x, pose.lookAt.x, behind),
        THREE.MathUtils.lerp(0.6 + height, pose.lookAt.y, behind),
        THREE.MathUtils.lerp(0, pose.lookAt.z, behind),
      );
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, pose.fov, Math.min(1, dt * 3));
    }
    this.camera.updateProjectionMatrix();
    this.syncEntities(menu ? [] : state.entities, dt, state.time);
    this.streaks.visible = state.boosting && moving;
    this.streaks.position.set(state.x, state.y, (this.elapsed * 80) % 50);
    this.lastStatus = state.status;
    if (this.quality === 'high' && !this.isSoftwareGl) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  private setRoadMode(mode: RoadModeId, laneCount?: number) {
    const count = roadFor(mode, laneCount).lanes.length;
    const key = roadProfileKey(mode, count);
    if (key === this.roadMode) return;
    this.scene.remove(this.road, this.scenery);
    let cached = this.roadModes.get(key);
    if (!cached) {
      this.road = this.buildRoad(mode, count);
      this.scenery = new THREE.Group();
      this.buildScenery(mode, count);
      cached = { road: this.road, scenery: this.scenery };
      this.roadModes.set(key, cached);
      this.ownedRoots.add(cached.road);
      this.ownedRoots.add(cached.scenery);
    }
    this.road = cached.road;
    this.scenery = cached.scenery;
    this.scene.add(this.road, this.scenery);
    this.roadMode = key;
  }

  private buildRoad(mode: RoadModeId, laneCount: number) {
    if (!this.asphalt) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#393b40';
      context.fillRect(0, 0, 256, 256);
      let seed = 13;
      for (let i = 0; i < 28000; i++) {
        seed = (seed * 16807) % 2147483647;
        const x = seed % 256;
        seed = (seed * 16807) % 2147483647;
        const y = seed % 256;
        context.fillStyle = i % 2 ? 'rgba(15,18,17,.13)' : 'rgba(220,220,210,.10)';
        context.fillRect(x, y, 1, 1);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(10, 200);
      texture.colorSpace = THREE.SRGBColorSpace;
      this.asphalt = texture;
      this.textures.add(texture);
    }
    return createRoadGeometry(mode, this.asphalt, laneCount);
  }

  private buildTerrain() {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(3000, 3000),
      new THREE.MeshStandardMaterial({ color: '#3e513f', roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -8, -400);
    this.outdoorTerrain.add(ground);
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(1200, 2200),
      new THREE.MeshStandardMaterial({ color: '#587579', metalness: 0.2, roughness: 0.45 }),
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(-660, -6.5, -400);
    this.outdoorTerrain.add(ocean);
  }

  private buildScenery(mode: RoadModeId, laneCount: number) {
    const metrics = roadMetrics(mode, laneCount);
    let seed = 1138;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const buildings = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({
        color: '#7a627f',
        roughness: 0.9,
        map: this.buildingTexture(),
      }),
      110,
    );
    for (let i = 0; i < 110; i++) {
      const h = 12 + rand() * 85,
        w = 10 + rand() * 22;
      m.compose(
        new THREE.Vector3(38 + metrics.sceneryOffset + rand() * 280, h / 2 - 8, -rand() * 950),
        q,
        new THREE.Vector3(w, h, w * 0.7),
      );
      buildings.setMatrixAt(i, m);
      buildings.setColorAt(
        i,
        new THREE.Color().setHSL(0.1 + rand() * 0.08, 0.07, 0.3 + rand() * 0.2),
      );
    }
    this.scenery.add(buildings);
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.25, 11, 6);
    const trunks = new THREE.InstancedMesh(
      trunkGeo,
      new THREE.MeshStandardMaterial({ color: '#746b50', roughness: 1 }),
      80,
    );
    const leaves = new THREE.InstancedMesh(
      this.palmFrondGeometry(),
      new THREE.MeshStandardMaterial({ color: '#344f35', side: THREE.DoubleSide, roughness: 1 }),
      640,
    );
    const obj = new THREE.Object3D();
    for (let i = 0; i < 80; i++) {
      const x = (i % 2 ? -1 : 1) * (15 + metrics.sceneryOffset + rand() * 8),
        z = 65 - i * 12;
      const height = 0.8 + rand() * 0.5;
      m.compose(new THREE.Vector3(x, 5.5 * height - 2, z), q, new THREE.Vector3(1, height, 1));
      trunks.setMatrixAt(i, m);
      for (let j = 0; j < 8; j++) {
        obj.position.set(x, 11 * height - 2, z);
        obj.rotation.set(0, (j * Math.PI) / 4 + rand() * 0.15, 0.03 + rand() * 0.16);
        obj.scale.setScalar(0.85 + rand() * 0.35);
        obj.updateMatrix();
        leaves.setMatrixAt(i * 8 + j, obj.matrix);
      }
    }
    this.scenery.add(trunks, leaves);
    const lamps = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.07, 0.12, 10, 6),
      new THREE.MeshStandardMaterial({ color: '#4e5755', metalness: 0.65, roughness: 0.4 }),
      40,
    );
    const arms = new THREE.InstancedMesh(
      new THREE.BoxGeometry(3.2, 0.1, 0.14),
      new THREE.MeshStandardMaterial({ color: '#4e5755', metalness: 0.65 }),
      40,
    );
    const bulbs = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.3, 0.08, 0.3),
      new THREE.MeshStandardMaterial({
        color: '#fff0ba',
        emissive: '#ffcf75',
        emissiveIntensity: 1.4,
      }),
      40,
    );
    for (let i = 0; i < 40; i++) {
      const side = i % 2 ? -1 : 1,
        z = 60 - Math.floor(i / 2) * 44;
      m.makeTranslation(side * metrics.lampX, 5, z);
      lamps.setMatrixAt(i, m);
      m.makeTranslation(side * (metrics.lampX - 1.5), 10, z);
      arms.setMatrixAt(i, m);
      m.makeTranslation(side * metrics.edgeX, 9.93, z);
      bulbs.setMatrixAt(i, m);
    }
    this.scenery.add(lamps, arms, bulbs);
    for (let i = 0; i < (this.roadModes.size === 0 ? 12 : 0); i++) {
      const hill = new THREE.Mesh(
        new THREE.ConeGeometry(130 + rand() * 140, 70 + rand() * 130, 6),
        new THREE.MeshStandardMaterial({ color: '#928c89', roughness: 1, flatShading: true }),
      );
      hill.position.set(-450 + i * 95, -18, -690 - rand() * 300);
      hill.rotation.y = rand() * 6;
      this.outdoorTerrain.add(hill);
    }
    for (let i = 0; i < GANTRY_LAYOUT.count; i++)
      this.scenery.add(
        this.makeSign(-GANTRY_LAYOUT.firstDistance - i * GANTRY_LAYOUT.spacing, mode, laneCount),
      );
    for (let i = 0; i < 4; i++)
      this.scenery.add(this.makeBillboard(i, -150 - i * 220, mode, laneCount));
    // Two identical kilometre segments let the nearest scenery wrap without popping.
    const nextSegment = this.scenery.clone(true);
    nextSegment.position.z = -SCENERY_LENGTH;
    this.scenery.add(nextSegment);
    this.scene.add(this.scenery);
  }

  private buildingTexture() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#606775';
    ctx.fillRect(0, 0, 64, 128);
    for (let y = 4; y < 128; y += 8)
      for (let x = 3; x < 64; x += 8) {
        ctx.fillStyle = (x + y) % 3 ? '#293d4d' : '#ac865e';
        ctx.fillRect(x, y, 4, 4);
      }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private palmFrondGeometry() {
    const vertices: number[] = [];
    const curve = (t: number) => 0.45 * Math.sin(t * Math.PI) - 1.65 * t * t;
    const triangle = (...points: number[][]) => {
      for (const point of points) vertices.push(...point);
    };
    for (let i = 0; i < 12; i++) {
      const t = i / 12,
        next = (i + 1) / 12;
      const x = t * 4.8,
        nx = next * 4.8,
        y = curve(t),
        ny = curve(next);
      triangle([x, y, -0.035], [nx, ny, -0.025], [x, y, 0.035]);
      triangle([x, y, 0.035], [nx, ny, -0.025], [nx, ny, 0.025]);
      if (i === 0) continue;
      const width = 0.12 + Math.sin(t * Math.PI) * 0.6;
      for (const side of [-1, 1])
        triangle([x - 0.15, y, 0], [x + 0.48, y - 0.11, side * width], [x + 0.17, y - 0.025, 0]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
  private makeSign(z: number, mode: RoadModeId, laneCount: number) {
    if (!this.gantryTexture) {
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 256;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#284b40';
      ctx.fillRect(0, 0, 1024, 256);
      ctx.strokeStyle = '#c8d4bc';
      ctx.lineWidth = 6;
      ctx.strokeRect(10, 10, 1004, 236);
      ctx.fillStyle = '#e8edda';
      ctx.textAlign = 'center';
      ctx.font = 'bold 52px sans-serif';
      ctx.fillText('PACIFIC COAST   /   NORTH', 512, 95);
      ctx.font = '42px sans-serif';
      ctx.fillText('↓           OPEN ROAD           ↓', 512, 183);
      const texture = new THREE.CanvasTexture(c);
      texture.colorSpace = THREE.SRGBColorSpace;
      this.gantryTexture = texture;
      this.textures.add(texture);
    }
    const group = createGantryGeometry(
      mode,
      new THREE.MeshStandardMaterial({ map: this.gantryTexture, roughness: 0.8 }),
      laneCount,
    );
    group.position.z = z;
    return group;
  }

  private makeBillboard(index: number, z: number, mode: RoadModeId, laneCount: number) {
    const group = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({
      color: '#596261',
      metalness: 0.65,
      roughness: 0.45,
    });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(14.6, 7.6, 0.4), metal);
    frame.position.y = 13;
    group.add(frame);
    for (const x of [-4, 4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, 13, 0.45), metal);
      post.position.set(x, 6.5, -0.1);
      group.add(post);
    }
    let texture = this.billboardTextures.get(index);
    if (!texture) {
      texture = new THREE.TextureLoader().load(
        asset(`reference/textures/billboard_${index}.jpg`),
        (loaded) => {
          if (this.disposed) loaded.dispose();
        },
      );
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      this.textures.add(texture);
      this.billboardTextures.set(index, texture);
    }
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      emissiveMap: texture,
      emissive: '#ffffff',
      emissiveIntensity: 0.2,
      roughness: 0.8,
    });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), material);
    panel.position.set(0, 13, 0.23);
    group.add(panel);
    const side = index % 2 ? -1 : 1;
    group.position.set(side * roadMetrics(mode, laneCount).billboardX, 0, z);
    group.rotation.y = -side * 0.25;
    return group;
  }

  private makeTraffic(variant: number, color?: string) {
    const group = new THREE.Group();
    const colors = ['#a9b9b1', '#e9d9ba', '#8f9baf', '#ba6a52', '#6a7772', '#d5b760'];
    const body = new THREE.MeshPhysicalMaterial({
      color: color ?? colors[variant % colors.length],
      metalness: 0.62,
      roughness: 0.28,
      clearcoat: 0.8,
    });
    const glass = new THREE.MeshPhysicalMaterial({
      color: '#24363e',
      metalness: 0.45,
      roughness: 0.1,
      clearcoat: 1,
    });
    const dark = new THREE.MeshStandardMaterial({ color: '#151b1b', roughness: 0.6 });
    const truck = variant % 5 === 4,
      van = variant % 5 === 3;
    const box = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      material: THREE.Material,
    ) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    box(1.9, 0.48, 4.3, 0, 0.58, 0, body);
    box(1.95, 0.12, 4.4, 0, 0.31, 0, dark);
    if (truck || van) {
      box(1.85, truck ? 2 : 1.4, truck ? 3 : 3.6, 0, truck ? 1.65 : 1.3, truck ? 0.5 : 0, body);
      box(1.65, 0.55, 0.08, 0, 1.24, -1.56, glass);
    } else {
      const cabin = box(1.62, 0.65, 1.95, 0, 1.08, 0.15, glass);
      cabin.rotation.x = 0.02;
      box(1.64, 0.08, 1.3, 0, 1.42, 0.28, body);
      box(0.07, 0.65, 1.9, -0.8, 1.08, 0.15, body);
      box(0.07, 0.65, 1.9, 0.8, 1.08, 0.15, body);
      box(1.75, 0.13, 1.1, 0, 0.86, -1.3, body);
    }
    for (const x of [-0.97, 0.97])
      for (const z of [-1.28, 1.25]) {
        const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.25, 16), dark);
        tire.rotation.z = Math.PI / 2;
        tire.position.set(x, 0.39, z);
        tire.castShadow = true;
        group.add(tire);
        const rim = new THREE.Mesh(
          new THREE.CylinderGeometry(0.25, 0.25, 0.26, 10),
          new THREE.MeshStandardMaterial({ color: '#8d9592', metalness: 0.9, roughness: 0.2 }),
        );
        rim.rotation.z = Math.PI / 2;
        rim.position.copy(tire.position);
        group.add(rim);
      }
    const rear = new THREE.MeshStandardMaterial({
      name: 'Brake',
      color: '#d92b1d',
      emissive: '#e5391c',
      emissiveIntensity: 2,
    });
    const head = new THREE.MeshStandardMaterial({
      color: '#fff8d8',
      emissive: '#fff0c8',
      emissiveIntensity: 1,
    });
    for (const x of [-0.67, 0.67]) {
      box(0.4, 0.09, 0.06, x, 0.75, 2.17, rear);
      box(0.4, 0.09, 0.06, x, 0.76, -2.17, head);
    }
    box(0.5, 0.16, 0.025, 0, 0.5, 2.21, new THREE.MeshStandardMaterial({ color: '#e4e4cb' }));
    return group;
  }

  private buildThrusters() {
    const group = new THREE.Group();
    const chrome = new THREE.MeshStandardMaterial({
      color: '#323c38',
      metalness: 0.9,
      roughness: 0.25,
    });
    for (const x of [-0.7, 0.7]) {
      const nozzle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.21, 0.3, 20, 1, true),
        chrome,
      );
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(x, 0.4, 2.25);
      this.nozzles.push(nozzle);
      group.add(nozzle);
    }
    // Enough flames for four built-in thrusters; layoutThrusters decides which burn and where.
    for (let i = 0; i < FLAME_SLOTS; i++) {
      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.15, 1.7, 14, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#d5f4a0',
          transparent: true,
          opacity: 0.75,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      flame.rotation.x = Math.PI / 2;
      flame.userData.base = new THREE.Vector3();
      flame.visible = false;
      this.exhausts.push(flame);
      group.add(flame);
    }
    this.layoutThrusters(undefined);
    return group;
  }

  private createTireBumpTexture(): THREE.Texture {
    if (this.tireBumpTexture) return this.tireBumpTexture;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 128, 128);
    // Circumferential tread grooves and micro rubber grain.
    for (let y = 0; y < 128; y += 8) {
      ctx.fillStyle = y % 16 === 0 ? '#505050' : '#969696';
      ctx.fillRect(0, y, 128, 2);
    }
    let seed = 47;
    for (let i = 0; i < 1800; i++) {
      seed = (seed * 16807) % 2147483647;
      const x = seed % 128;
      seed = (seed * 16807) % 2147483647;
      const y = seed % 128;
      ctx.fillStyle = i % 2 ? 'rgba(20,20,20,0.35)' : 'rgba(235,235,235,0.25)';
      ctx.fillRect(x, y, 2, 1);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    this.tireBumpTexture = tex;
    this.textures.add(tex);
    return tex;
  }

  private createSoftGlowTexture(stretchX = 1): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.save();
    ctx.translate(64, 32);
    ctx.scale(stretchX, 1);
    const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.58)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(-64, -32, 128, 64);
    ctx.restore();
    const tex = new THREE.CanvasTexture(c);
    this.textures.add(tex);
    return tex;
  }

  /** Rear brake glow bar + asphalt bounce, amber turn signals, headlight cones, and active airbrake wing. */
  private buildPlayerEffects() {
    const group = new THREE.Group();
    const wideGlow = this.createSoftGlowTexture(1.9);
    const radialGlow = this.createSoftGlowTexture(1.0);

    // 1. Rear full-width brake light blazing core strip + wide crimson bloom halo.
    this.brakeCoreMat = new THREE.MeshBasicMaterial({
      color: '#ff341e',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: false,
    });
    this.brakeCoreMesh = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.052, 0.04), this.brakeCoreMat);
    this.brakeCoreMesh.position.set(0, 0.84, 2.135);
    this.brakeCoreMesh.visible = false;
    group.add(this.brakeCoreMesh);

    this.brakeFlareMat = new THREE.MeshBasicMaterial({
      color: '#ff1e0e',
      map: wideGlow,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.brakeFlareMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 0.56), this.brakeFlareMat);
    this.brakeFlareMesh.position.set(0, 0.84, 2.19);
    group.add(this.brakeFlareMesh);

    // 2. Crimson brake reflection pool on the asphalt behind the tail + dynamic rear PointLight.
    this.brakeRoadMat = new THREE.MeshBasicMaterial({
      color: '#ff1b0e',
      map: radialGlow,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const brakeRoad = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 4.0), this.brakeRoadMat);
    brakeRoad.rotation.x = -Math.PI / 2;
    brakeRoad.position.set(0, 0.028, 3.05);
    group.add(brakeRoad);

    this.brakePointLight = new THREE.PointLight('#ff2212', 0.25, 10, 1.6);
    this.brakePointLight.position.set(0, 0.82, 2.65);
    group.add(this.brakePointLight);

    // 3. Softly feathered LED headlight ground projection cones ahead of the nose (-Z).
    this.headlightBeams = new THREE.Group();
    const beamCanvas = document.createElement('canvas');
    beamCanvas.width = 128;
    beamCanvas.height = 256;
    const bctx = beamCanvas.getContext('2d')!;
    const bimg = bctx.createImageData(128, 256);
    for (let y = 0; y < 256; y++) {
      // v = 0 at the bumper (bottom of texture, y = 255), v = 1 far ahead (y = 0).
      const v = 1 - y / 255;
      // Smoothly widening cone half-width from 0.16 at bumper to 0.48 far ahead.
      const halfWidth = 0.16 + v * 0.32;
      // Longitudinal intensity: gentle entry right at bumper, peak near front, smooth fade forward.
      const forwardFade = Math.pow(Math.max(0, 1 - v), 1.75) * Math.min(1, v * 14);
      for (let x = 0; x < 128; x++) {
        const u = (x / 127 - 0.5) * 2; // -1..1
        const lateral = Math.max(0, 1 - Math.abs(u) / halfWidth);
        const soft = lateral * lateral * (3 - 2 * lateral);
        const alpha = Math.min(255, Math.round(forwardFade * soft * 220));
        const idx = (y * 128 + x) * 4;
        bimg.data[idx] = 242;
        bimg.data[idx + 1] = 247;
        bimg.data[idx + 2] = 255;
        bimg.data[idx + 3] = alpha;
      }
    }
    bctx.putImageData(bimg, 0, 0);
    const beamTex = new THREE.CanvasTexture(beamCanvas);
    this.textures.add(beamTex);
    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      color: '#e8f1ff',
      map: beamTex,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      const cone = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 14.0), this.headlightBeamMat);
      cone.rotation.x = -Math.PI / 2;
      cone.position.set(side * 0.68, 0.032, -8.85);
      this.headlightBeams.add(cone);
    }
    group.add(this.headlightBeams);

    // 4. Amber directional turn signal corner LEDs (rear & front corners).
    const signalMat = new THREE.MeshBasicMaterial({
      color: '#ffaa18',
      toneMapped: false,
    });
    const signalGeo = new THREE.BoxGeometry(0.22, 0.055, 0.06);
    const signalHaloMat = new THREE.MeshBasicMaterial({
      color: '#ff9810',
      map: radialGlow,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const signalHaloGeo = new THREE.PlaneGeometry(0.58, 0.34);
    this.turnLeftGroup = new THREE.Group();
    this.turnRightGroup = new THREE.Group();
    for (const [side, container] of [
      [-1, this.turnLeftGroup],
      [1, this.turnRightGroup],
    ] as const) {
      // Rear corner turn signal (+Z is rear in player space).
      const rearLed = new THREE.Mesh(signalGeo, signalMat);
      rearLed.position.set(side * 0.83, 0.83, 2.14);
      container.add(rearLed);
      const rearHalo = new THREE.Mesh(signalHaloGeo, signalHaloMat);
      rearHalo.position.set(side * 0.85, 0.83, 2.19);
      container.add(rearHalo);
      // Front fender corner indicator (-Z is nose in player space).
      const frontLed = new THREE.Mesh(signalGeo, signalMat);
      frontLed.position.set(side * 0.84, 0.5, -2.02);
      container.add(frontLed);
      const frontHalo = new THREE.Mesh(signalHaloGeo, signalHaloMat);
      frontHalo.position.set(side * 0.88, 0.5, -2.06);
      container.add(frontHalo);
      container.visible = false;
      group.add(container);
    }

    // 5. Active forged-carbon rear aero airbrake with sculpted endplates & center 3rd brake LED.
    this.activeWingRoot = new THREE.Group();
    const carbonMat = new THREE.MeshPhysicalMaterial({
      color: '#111317',
      metalness: 0.16,
      roughness: 0.42,
      clearcoat: 0.25,
      clearcoatRoughness: 0.28,
    });
    const strutMat = new THREE.MeshStandardMaterial({
      color: '#2d3238',
      metalness: 0.9,
      roughness: 0.24,
    });
    this.activeWingBrakeMat = new THREE.MeshStandardMaterial({
      color: '#6b0a06',
      emissive: '#ff1f0e',
      emissiveIntensity: 0.25,
      roughness: 0.2,
    });
    this.activeWingBlade = new THREE.Group();
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.74, -0.095);
    bladeShape.lineTo(0.74, -0.095);
    bladeShape.quadraticCurveTo(0.76, 0, 0.72, 0.095);
    bladeShape.lineTo(-0.72, 0.095);
    bladeShape.quadraticCurveTo(-0.76, 0, -0.74, -0.095);
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 2,
    });
    bladeGeo.rotateX(Math.PI / 2);
    const bladeMesh = new THREE.Mesh(bladeGeo, carbonMat);
    bladeMesh.castShadow = true;
    this.activeWingBlade.add(bladeMesh);
    // Subtle aero endplates and trailing-edge center high-mount LED brake bar (CHMSL).
    const endplateGeo = new THREE.BoxGeometry(0.022, 0.055, 0.2);
    for (const side of [-1, 1]) {
      const endplate = new THREE.Mesh(endplateGeo, carbonMat);
      endplate.position.set(side * 0.75, -0.01, 0);
      this.activeWingBlade.add(endplate);
    }
    const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.026, 0.022), this.activeWingBrakeMat);
    chmsl.position.set(0, -0.008, 0.096);
    this.activeWingBlade.add(chmsl);
    this.activeWingBlade.position.set(0, 0.935, 1.98);
    this.activeWingBlade.visible = false;
    this.activeWingRoot.add(this.activeWingBlade);
    const strutGeo = new THREE.BoxGeometry(0.036, 0.17, 0.07);
    this.activeWingStruts = [];
    for (const x of [-0.46, 0.46]) {
      const strut = new THREE.Mesh(strutGeo, strutMat);
      strut.position.set(x, 0.92, 1.98);
      strut.visible = false;
      this.activeWingStruts.push(strut);
      this.activeWingRoot.add(strut);
    }
    group.add(this.activeWingRoot);

    return group;
  }

  private syncEntities(entities: Entity[], dt: number, time: number) {
    this.entityIds.clear();
    for (const entity of entities) this.entityIds.add(entity.id);
    for (const [id, group] of this.entityMeshes)
      if (!this.entityIds.has(id)) {
        this.releaseEntity(group);
        this.entityMeshes.delete(id);
      }
    for (const entity of entities) {
      const spec = trafficSpec(entity.variant);
      const variant = TRAFFIC_CATALOG.indexOf(spec);
      const appearance =
        spec.livery === 'none'
          ? Math.abs(Math.trunc(entity.appearance ?? entity.id)) % TRAFFIC_PAINTS.length
          : 0;
      const key =
        entity.kind === 'traffic'
          ? `traffic:${variant}:${appearance}`
          : entity.kind === 'barrier'
            ? `barrier:${entity.y > 0 ? 'flying' : 'ground'}`
            : entity.kind === 'ramp'
              ? `ramp:${normalizeRampKind(entity.rampKind)}`
              : `${entity.kind}:${entity.pickup ?? ''}`;
      let group = this.entityMeshes.get(entity.id);
      if (group && group.userData.entityKey !== key) {
        this.releaseEntity(group);
        group = undefined;
      }
      if (!group) {
        let template = this.entityTemplates.get(key);
        if (!template) {
          template =
            entity.kind === 'traffic'
              ? this.fleetTemplate(variant, appearance)
              : this.makePickup(entity);
          this.entityTemplates.set(key, template);
          this.ownedRoots.add(template);
        }
        group = this.entityPools.get(key)?.pop() ?? template.clone(true);
        if (entity.kind === 'traffic' && !this.trafficLights.has(group)) {
          this.trafficLights.set(group, createTrafficLights(group));
        }
        group.userData.entityKey = key;
        this.entityMeshes.set(entity.id, group);
        this.scene.add(group);
      }
      const hitObstacle =
        this.crashSim?.obstacle && this.crashSim.obstacle.entityId === entity.id
          ? this.crashSim.obstacle
          : null;
      if (hitObstacle) {
        group.position.set(
          entity.x + hitObstacle.offset.x,
          entity.y + hitObstacle.offset.y,
          entity.z + hitObstacle.offset.z,
        );
      } else {
        group.position.set(entity.x, entity.y, entity.z);
      }
      const lights = this.trafficLights.get(group);
      const pose = trafficRoadPose(entity);
      if (lights)
        updateTrafficLights(lights, { signal: pose.signal, braking: entity.braking }, time);
      if (entity.kind === 'traffic') {
        if (!hitObstacle) {
          group.rotation.order = 'XYZ';
          animateTrafficVehicle(group, time, entity.speed ?? spec.cruiseSpeed, pose.steer);
          group.rotation.y = pose.heading;
          group.rotation.z = 0;
          const targetPitch = entity.braking ? -0.042 : 0;
          group.rotation.x += (targetPitch - group.rotation.x) * Math.min(1, dt * 8);
        } else {
          group.rotation.order = 'YXZ';
          group.rotation.set(
            hitObstacle.rot.x,
            pose.heading + hitObstacle.rot.y,
            hitObstacle.rot.z,
          );
        }
      }
      if (entity.kind === 'pickup') {
        group.position.y += Math.sin(this.elapsed * 3 + entity.id) * 0.16;
        group.rotation.y += dt * 1.6;
      }
      if (entity.kind === 'barrier') {
        animateBarricade(group, time + entity.id * 0.21);
        if (hitObstacle) group.rotation.set(hitObstacle.rot.x, hitObstacle.rot.y, hitObstacle.rot.z);
        else group.rotation.set(0, 0, 0);
      }
      if (entity.kind === 'ramp') animateLaunchRamp(group, time);
    }
  }

  private createSmokeTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    // Multi-lobed soft radial cloud puff so rising engine smoke looks genuinely volumetric.
    for (const [cx, cy, r, a] of [
      [64, 64, 54, 0.82],
      [46, 54, 38, 0.6],
      [80, 58, 36, 0.56],
      [60, 78, 40, 0.58],
    ]) {
      const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
      grad.addColorStop(0, `rgba(46, 48, 54, ${a})`);
      grad.addColorStop(0.5, `rgba(74, 78, 86, ${a * 0.58})`);
      grad.addColorStop(1, 'rgba(32, 34, 40, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(c);
    this.textures.add(tex);
    return tex;
  }

  private createShockwaveTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 18, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255, 160, 56, 0)');
    grad.addColorStop(0.52, 'rgba(255, 132, 36, 0.16)');
    grad.addColorStop(0.74, 'rgba(255, 184, 82, 0.62)');
    grad.addColorStop(0.88, 'rgba(255, 92, 24, 0.28)');
    grad.addColorStop(1, 'rgba(255, 48, 8, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    this.textures.add(tex);
    return tex;
  }

  private buildCrashEffects() {
    const group = new THREE.Group();

    // 1. Tight, softly feathered fiery amber impact concussion flash on the tarmac.
    const shockwaveTex = this.createShockwaveTexture();
    this.crashTextures.push(shockwaveTex);
    this.crashShockwaveMat = new THREE.MeshBasicMaterial({
      color: '#ff9638',
      map: shockwaveTex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.crashShockwave = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      this.crashShockwaveMat,
    );
    this.crashShockwave.rotation.x = -Math.PI / 2;
    group.add(this.crashShockwave);

    // 2. Dynamic fiery impact flash light kept permanently in the scene at intensity 0
    // so toggling crashGroup visibility never changes NUM_POINT_LIGHTS or triggers shader recompiles.
    this.crashFlashLight = new THREE.PointLight('#ff8228', 0, 20, 1.5);
    this.crashFlashLight.position.set(0, 1.5, 0);
    this.scene.add(this.crashFlashLight);
    const emberTex = this.createSoftGlowTexture(1.0);
    this.crashTextures.push(emberTex);
    this.crashEmberSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: emberTex,
        color: '#ff5210',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.crashEmberSprite.visible = false;
    group.add(this.crashEmberSprite);

    // 3. Pre-allocated 3D physical debris pieces (detached wheel, paint panels, carbon, glass, trim).
    this.crashPaintMat = new THREE.MeshPhysicalMaterial({
      color: '#e8ebe6',
      metalness: 0.45,
      roughness: 0.22,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: '#14171c',
      metalness: 0.2,
      roughness: 0.46,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#c8e4f4',
      metalness: 0.1,
      roughness: 0.06,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#9c1f16',
      emissive: '#540a05',
      emissiveIntensity: 0.4,
      roughness: 0.3,
    });
    const panelGeo = new THREE.BoxGeometry(1, 1, 1);
    const glassGeo = new THREE.OctahedronGeometry(0.65, 0);

    // Detached realistic 3D wheel assembly (index 0).
    const wheelGroup = new THREE.Group();
    const tireMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.34, 0.34, 0.27, 20),
      new THREE.MeshStandardMaterial({
        color: '#16181a',
        roughness: 0.9,
        bumpMap: this.createTireBumpTexture(),
        bumpScale: 0.015,
      }),
    );
    tireMesh.rotation.z = Math.PI / 2;
    tireMesh.castShadow = true;
    wheelGroup.add(tireMesh);
    const rimMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.28, 12),
      new THREE.MeshStandardMaterial({ color: '#cfd4d8', metalness: 0.9, roughness: 0.2 }),
    );
    rimMesh.rotation.z = Math.PI / 2;
    wheelGroup.add(rimMesh);
    const rotorHub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.295, 10),
      new THREE.MeshStandardMaterial({ color: '#d82218', metalness: 0.6, roughness: 0.3 }),
    );
    rotorHub.rotation.z = Math.PI / 2;
    wheelGroup.add(rotorHub);
    wheelGroup.visible = false;
    this.crashDebrisMeshes = [wheelGroup];
    group.add(wheelGroup);

    for (let i = 1; i < 22; i++) {
      const mat = i <= 6 ? this.crashPaintMat : i <= 11 ? carbonMat : i <= 17 ? glassMat : trimMat;
      const geo = i >= 12 && i <= 17 ? glassGeo : panelGeo;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = i <= 11;
      mesh.visible = false;
      this.crashDebrisMeshes.push(mesh);
      group.add(mesh);
    }

    // 4. 56 razor-thin incandescent amber-orange metallic spark streaks.
    const sparkGeo = new THREE.BoxGeometry(0.016, 0.016, 0.32);
    this.crashSparkMeshes = [];
    for (let i = 0; i < 56; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#ff9a2e',
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const spark = new THREE.Mesh(sparkGeo, mat);
      spark.visible = false;
      this.crashSparkMeshes.push(spark);
      group.add(spark);
    }

    // 5. 28 volumetric rising engine smoke sprites.
    const smokeTex = this.createSmokeTexture();
    this.crashTextures.push(smokeTex);
    if (this.tireBumpTexture) this.crashTextures.push(this.tireBumpTexture);
    this.crashSmokeSprites = [];
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: '#c8cdd6',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.crashSmokeSprites.push(sprite);
      group.add(sprite);
    }

    return group;
  }

  /** Stage 1: Upload all procedural crash textures (smoke, shockwave, ember, tire bump) to GPU VRAM. */
  preloadCrashTextures() {
    if (this.disposed) return;
    for (const tex of this.crashTextures) this.renderer.initTexture(tex);
  }

  /** Stage 2: Pre-compile all crash debris, glass, spark, and damaged-electricals shaders. */
  preloadCrashShaders() {
    if (this.disposed) return;
    const toggled: Array<{ obj: THREE.Object3D; prev: boolean }> = [];
    const show = (obj: THREE.Object3D | undefined) => {
      if (!obj || obj.visible) return;
      toggled.push({ obj, prev: obj.visible });
      obj.visible = true;
    };

    show(this.crashGroup);
    show(this.crashShockwave);
    show(this.crashEmberSprite);
    for (const obj of this.crashDebrisMeshes) show(obj);
    for (const mesh of this.crashSparkMeshes) show(mesh);
    for (const sprite of this.crashSmokeSprites) show(sprite);
    show(this.brakeCoreMesh);
    show(this.brakeFlareMesh);
    show(this.turnLeftGroup);
    show(this.turnRightGroup);
    show(this.activeWingRoot);
    show(this.activeWingBlade);

    // Compile for both the EffectComposer render buffer (High quality) and direct screen output (Performance).
    const prevTarget = this.renderer.getRenderTarget();
    try {
      if (!this.isSoftwareGl) {
        this.renderer.setRenderTarget(this.composer.readBuffer);
        this.renderer.compile(this.crashGroup, this.camera, this.scene);
        this.renderer.compile(this.player, this.camera, this.scene);
      }
      this.renderer.setRenderTarget(null);
      this.renderer.compile(this.crashGroup, this.camera, this.scene);
      this.renderer.compile(this.player, this.camera, this.scene);
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      for (let i = toggled.length - 1; i >= 0; i--) {
        toggled[i].obj.visible = toggled[i].prev;
      }
    }
  }

  /**
   * Stage 3: Execute a tiny 8x8 offscreen warm-up draw so Three.js's WebGLSpriteRenderer
   * (smoke + ember sprites) and crash geometry VAOs compile & bind before impact ever occurs.
   */
  preloadCrashGpuPass() {
    if (this.disposed) return;
    const warmTarget = new THREE.WebGLRenderTarget(8, 8);
    const warmCamera = new THREE.PerspectiveCamera(60, 1, 0.1, 20);
    warmCamera.position.set(0, 0.8, 5);
    warmCamera.lookAt(0, 0.5, 0);
    warmCamera.updateMatrixWorld();

    const toggled: Array<{ obj: THREE.Object3D; prev: boolean }> = [];
    const show = (obj: THREE.Object3D | undefined) => {
      if (!obj || obj.visible) return;
      toggled.push({ obj, prev: obj.visible });
      obj.visible = true;
    };

    const smoke0 = this.crashSmokeSprites[0];
    const spark0 = this.crashSparkMeshes[0];
    const debris0 = this.crashDebrisMeshes[0];
    const prevSmokeOpacity = smoke0 ? (smoke0.material as THREE.SpriteMaterial).opacity : 0;
    const prevEmberOpacity = (this.crashEmberSprite.material as THREE.SpriteMaterial).opacity;
    const prevShockOpacity = this.crashShockwaveMat.opacity;
    const prevTarget = this.renderer.getRenderTarget();

    try {
      show(this.crashGroup);
      show(this.crashShockwave);
      show(this.crashEmberSprite);
      show(smoke0);
      show(spark0);
      show(debris0);
      this.crashShockwaveMat.opacity = 0.5;
      (this.crashEmberSprite.material as THREE.SpriteMaterial).opacity = 0.5;
      if (smoke0) (smoke0.material as THREE.SpriteMaterial).opacity = 0.5;
      this.renderer.setRenderTarget(warmTarget);
      this.renderer.render(this.scene, warmCamera);
    } finally {
      this.renderer.setRenderTarget(prevTarget);
      this.crashShockwaveMat.opacity = prevShockOpacity;
      (this.crashEmberSprite.material as THREE.SpriteMaterial).opacity = prevEmberOpacity;
      if (smoke0) (smoke0.material as THREE.SpriteMaterial).opacity = prevSmokeOpacity;
      for (let i = toggled.length - 1; i >= 0; i--) {
        toggled[i].obj.visible = toggled[i].prev;
      }
      warmTarget.dispose();
    }
  }

  private syncCrashVisuals(
    cs: CrashSimulation,
    lighting: ReturnType<typeof computeCrashLighting>,
  ) {
    // Tight fiery concussion flash, impact point light, and smoldering under-hood ember glow.
    this.crashShockwave.visible = lighting.shockwaveOpacity > 0.01;
    this.crashShockwave.position.set(
      cs.impact.playerX + cs.impactSide * 0.45,
      Math.max(0.08, cs.impact.playerY + 0.18),
      -1.35,
    );
    this.crashShockwave.scale.setScalar(lighting.shockwaveScale);
    this.crashShockwaveMat.opacity = lighting.shockwaveOpacity;

    this.crashFlashLight.intensity = lighting.impactFlashIntensity;
    this.crashFlashLight.position.set(cs.pos.x, Math.max(0.65, cs.pos.y + 0.6), cs.pos.z - 0.6);

    const noseX = -Math.sin(cs.rot.y) * 1.2;
    const noseZ = -Math.cos(cs.rot.y) * 1.2;
    const emberFlicker = 0.55 + Math.sin(cs.realTime * 21) * 0.22 + Math.cos(cs.realTime * 34) * 0.14;
    this.crashEmberSprite.visible = true;
    this.crashEmberSprite.position.set(
      cs.pos.x + noseX,
      Math.max(0.35, cs.pos.y + 0.45),
      cs.pos.z + noseZ,
    );
    this.crashEmberSprite.scale.setScalar(1.05 + emberFlicker * 0.45);
    (this.crashEmberSprite.material as THREE.SpriteMaterial).opacity =
      (cs.realTime < 0.28 ? 0.72 : 0.36) * emberFlicker;

    // Sync 3D physical debris pieces (wheel, paint, carbon, shattered glass, trim).
    for (let i = 0; i < this.crashDebrisMeshes.length; i++) {
      const obj = this.crashDebrisMeshes[i];
      const piece = cs.debris[i];
      if (!piece || !piece.active || (piece.kind === 'wheel' && !cs.detachedWheel)) {
        obj.visible = false;
        continue;
      }
      obj.visible = true;
      obj.position.set(piece.pos.x, piece.pos.y, piece.pos.z);
      obj.rotation.set(piece.rot.x, piece.rot.y, piece.rot.z);
      obj.scale.set(piece.scale.x, piece.scale.y, piece.scale.z);
    }

    // Sync incandescent metallic sparks oriented along velocity streaks.
    for (let i = 0; i < this.crashSparkMeshes.length; i++) {
      const mesh = this.crashSparkMeshes[i];
      const spark = cs.sparks[i];
      if (!spark || !spark.active) {
        mesh.visible = false;
        continue;
      }
      const lifeRatio = 1 - spark.age / spark.life;
      mesh.visible = true;
      mesh.position.set(spark.pos.x, spark.pos.y, spark.pos.z);
      const speed = Math.hypot(spark.vel.x, spark.vel.y, spark.vel.z);
      this.crashTempTarget.set(
        spark.pos.x + spark.vel.x,
        spark.pos.y + spark.vel.y,
        spark.pos.z + spark.vel.z,
      );
      mesh.lookAt(this.crashTempTarget);
      mesh.scale.set(1, 1, THREE.MathUtils.clamp(speed * 0.052, 0.35, 1.55));
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.92, lifeRatio * 1.15);
      // Hot golden-amber core cooling rapidly into glowing molten orange-red embers.
      mat.color.setRGB(1, 0.26 + lifeRatio * 0.48, 0.02 + lifeRatio * lifeRatio * 0.16);
    }

    // Sync rising billowing engine smoke puffs.
    for (let i = 0; i < this.crashSmokeSprites.length; i++) {
      const sprite = this.crashSmokeSprites[i];
      const puff = cs.smoke[i];
      if (!puff || !puff.active) {
        sprite.visible = false;
        continue;
      }
      const t = puff.age / puff.life;
      const fadeIn = Math.min(1, t * 6);
      const fadeOut = Math.pow(Math.max(0, 1 - t), 1.35);
      sprite.visible = true;
      sprite.position.set(puff.pos.x, puff.pos.y, puff.pos.z);
      sprite.scale.setScalar(puff.scale);
      const mat = sprite.material as THREE.SpriteMaterial;
      mat.rotation = puff.rotation;
      mat.opacity = Math.min(0.88, puff.opacity * 1.3) * fadeIn * fadeOut;
      // Dark oily engine soot near the hood softening slightly into grey vapour as it rises.
      const tint = 0.65 + t * 0.35;
      mat.color.setRGB(tint, tint, tint * 1.04);
    }
  }

  private fleetTemplate(variant: number, appearance: number): THREE.Group {
    let base = this.trafficTemplates.get(variant);
    if (!base) {
      base = createTrafficVehicle(variant);
      this.trafficTemplates.set(variant, base);
      this.ownedRoots.add(base);
    }
    const template = base.clone(true);
    const copies = new Map<THREE.Material, THREE.Material>();
    template.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const paint = (material: THREE.Material) => {
        if (!(material instanceof THREE.MeshStandardMaterial) || material.name !== 'Paint')
          return material;
        let copy = copies.get(material);
        if (!copy) {
          copy = material.clone();
          (copy as THREE.MeshStandardMaterial).color.set(TRAFFIC_PAINTS[appearance].color);
          copies.set(material, copy);
        }
        return copy;
      };
      object.material = Array.isArray(object.material)
        ? object.material.map(paint)
        : paint(object.material);
    });
    return template;
  }

  private releaseEntity(group: THREE.Group) {
    this.scene.remove(group);
    group.rotation.set(0, 0, 0);
    const key = group.userData.entityKey as string;
    let pool = this.entityPools.get(key);
    if (!pool) {
      pool = [];
      this.entityPools.set(key, pool);
    }
    // Clones share their prototype's geometry and material. Only the scene nodes are recycled.
    const traffic = key.startsWith('traffic:');
    const dormantTraffic = traffic
      ? [...this.entityPools.entries()].reduce(
          (count, [poolKey, groups]) =>
            count + (poolKey.startsWith('traffic:') ? groups.length : 0),
          0,
        )
      : 0;
    if (pool.length < (traffic ? 2 : 24) && (!traffic || dormantTraffic < 96)) pool.push(group);
    else {
      disposeInstanceBuffers(group);
      const lights = this.trafficLights.get(group);
      if (lights) {
        disposeTrafficLights(lights);
        this.trafficLights.delete(group);
      }
    }
  }
  private makePickup(entity: Entity) {
    const group = new THREE.Group();
    if (entity.kind === 'ramp') {
      return createLaunchRamp(normalizeRampKind(entity.rampKind));
    }
    if (entity.kind === 'barrier') {
      return createBarricade(entity.y > 0);
    }
    const colors: Record<string, string> = {
      bolt: '#dcf569',
      air: '#9be4ee',
      shield: '#84f2c4',
      magnet: '#ed98d3',
      double: '#ffe7a4',
      rocket: '#ffa166',
    };
    const color = colors[entity.pickup ?? 'bolt'];
    const mat = new THREE.MeshStandardMaterial({
      color,
      metalness: 0.65,
      roughness: 0.2,
      emissive: color,
      emissiveIntensity: 0.7,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.07, 8, 20), mat);
    group.add(ring);
    const icon = new THREE.Mesh(
      new THREE.OctahedronGeometry(entity.pickup === 'bolt' ? 0.23 : 0.32),
      mat,
    );
    group.add(icon);
    if (entity.pickup && entity.pickup !== 'bolt') {
      const labels = {
        air: 'AIR',
        shield: 'SHIELD',
        magnet: 'MAGNET',
        double: '2×',
        rocket: 'ROCKET',
      };
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 96;
      const context = canvas.getContext('2d')!;
      context.fillStyle = 'rgba(12, 22, 20, 0.88)';
      context.fillRect(0, 0, 320, 96);
      context.strokeStyle = color;
      context.lineWidth = 5;
      context.strokeRect(3, 3, 314, 90);
      context.font = 'bold 46px sans-serif';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillStyle = color;
      context.fillText(labels[entity.pickup], 160, 49);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      this.textures.add(texture);
      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: texture, depthWrite: false, toneMapped: false }),
      );
      label.position.y = 1.05;
      label.scale.set(2.1, 0.63, 1);
      group.add(label);
    }
    return group;
  }
  private createShadow() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 192;
    const ctx = c.getContext('2d')!;
    // Soft ambient outer penumbra.
    ctx.save();
    ctx.translate(64, 96);
    ctx.scale(1, 1.45);
    const outer = ctx.createRadialGradient(0, 0, 14, 0, 0, 62);
    outer.addColorStop(0, 'rgba(0,0,0,0.88)');
    outer.addColorStop(0.55, 'rgba(0,0,0,0.52)');
    outer.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = outer;
    ctx.fillRect(-64, -64, 128, 128);
    ctx.restore();
    // Dense under-chassis occlusion footprint + 4 tyre contact patches.
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.beginPath();
    ctx.roundRect(30, 32, 68, 128, 22);
    ctx.fill();
    for (const [tx, ty] of [
      [34, 52],
      [94, 52],
      [34, 140],
      [94, 140],
    ]) {
      const patch = ctx.createRadialGradient(tx, ty, 2, tx, ty, 16);
      patch.addColorStop(0, 'rgba(0,0,0,0.95)');
      patch.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = patch;
      ctx.fillRect(tx - 16, ty - 16, 32, 32);
    }
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 5.9),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(c),
        transparent: true,
        depthWrite: false,
        opacity: 0.84,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  }
  private createStreaks() {
    const points: number[] = [];
    for (let i = 0; i < 60; i++) {
      const x = (Math.random() - 0.5) * 60,
        y = Math.random() * 28,
        z = Math.random() * -100;
      if (Math.abs(x) < 5) continue;
      points.push(x, y, z, x, y, z + 5);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color: '#fff3c0', transparent: true, opacity: 0.35 }),
    );
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    ++this.modelRequest;
    this.bloom.dispose();
    this.output.dispose();
    this.composer.dispose();
    this.sun.shadow.dispose();
    this.environmentGenerator?.dispose();
    this.environmentGenerator = null;
    this.scene.environment = null;
    if (this.environmentTarget && this.environmentTarget !== this.studioEnvTarget) {
      this.environmentTarget.dispose();
    }
    this.environmentTarget = null;
    this.studioEnvTarget?.dispose();
    this.studioEnvTarget = null;
    this.disposeObjects(
      [
        this.scene,
        ...this.ownedRoots,
        ...this.trafficLights.keys(),
        ...[...this.entityPools.values()].flat(),
      ],
      this.textures,
    );
    if (this.afterDrawTimer) window.clearTimeout(this.afterDrawTimer);
    this.renderer.dispose();
    this.scene.clear();
    this.entityMeshes.clear();
    this.entityPools.clear();
    this.trafficLights.clear();
    this.entityTemplates.clear();
    this.modelCache.clear();
    this.modelLoads.clear();
    this.trafficTemplates.clear();
    this.roadModes.clear();
    this.billboardTextures.clear();
    this.gantryTexture = null;
    this.asphalt = null;
    this.tireBumpTexture = null;
    this.ownedRoots.clear();
    this.textures.clear();
    this.crashTextures = [];
  }

  private disposeObjects(
    roots: Iterable<THREE.Object3D>,
    extraTextures: Iterable<THREE.Texture> = [],
  ) {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set(extraTextures);
    const instances = new Set<THREE.InstancedMesh>();
    for (const root of roots)
      root.traverse((object) => {
        if (
          object instanceof THREE.Mesh ||
          object instanceof THREE.Line ||
          object instanceof THREE.Points
        ) {
          geometries.add(object.geometry);
          for (const material of Array.isArray(object.material)
            ? object.material
            : [object.material])
            materials.add(material);
        }
        if (object instanceof THREE.InstancedMesh) instances.add(object);
        if (object instanceof THREE.Sprite) materials.add(object.material);
      });
    for (const material of materials) {
      for (const value of Object.values(material))
        if (value instanceof THREE.Texture) textures.add(value);
      if (material instanceof THREE.ShaderMaterial) {
        for (const uniform of Object.values(material.uniforms))
          if (uniform.value instanceof THREE.Texture) textures.add(uniform.value);
      }
    }
    for (const instance of instances) instance.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
  }
}
