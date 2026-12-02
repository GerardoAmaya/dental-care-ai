'use client';

import { isPending, type Finding } from '@dental/shared';
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import {
  type ComponentRef,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type Group,
  type MeshStandardMaterial,
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  MathUtils,
  Matrix4,
  Quaternion,
  Spherical,
  Vector3,
} from 'three';
import {
  basis,
  BOX_FACES,
  CROWN_SIZE,
  findingsForView,
  placeTeeth,
  ROOT_LENGTH,
  type MouthView,
  type ToothPlacement,
  type Vec3,
} from './arch';

// Colores de material del visor 3D, definidos una sola vez. Los de estado
// (pendiente y hecho) salen de los tokens del tema, igual que en el 2D; los
// realistas describen materiales (esmalte, resina, porcelana), no interfaz.
const MATERIAL = {
  enamel: '#ece6d8',
  enamelClinical: '#e3e9e6',
  caries: '#6b4a2b',
  resin: '#e2d9c3',
  porcelain: '#f6f3ec',
  root: '#d9cdb4',
  metal: '#9aa3a8',
} as const;

interface Palette {
  pending: string;
  done: string;
}

// Lee los tokens del tema y los vuelve a leer al cambiar de tema.
function useThemePalette(): Palette {
  const read = (): Palette => {
    const style = getComputedStyle(document.documentElement);
    return {
      pending: style.getPropertyValue('--color-odontogram-pending').trim() || '#c62828',
      done: style.getPropertyValue('--color-odontogram-done').trim() || '#1565c0',
    };
  };
  const [palette, setPalette] = useState<Palette>(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setPalette(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);
  return palette;
}

// Corona: caja subdividida con las esquinas redondeadas. Conserva los seis
// grupos de cara de BoxGeometry, que son las superficies (BOX_FACES).
function crownGeometry(width: number, height: number, depth: number): BoxGeometry {
  const geometry = new BoxGeometry(width, height, depth, 5, 5, 5);
  const position = geometry.attributes.position!;
  const half = new Vector3(width / 2, height / 2, depth / 2);
  const point = new Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).divide(half);
    // Hunde las esquinas: más hundimiento cuanto más cerca de una arista.
    const corner = point.x ** 2 * point.y ** 2 + point.y ** 2 * point.z ** 2 + point.z ** 2 * point.x ** 2;
    point.multiplyScalar(1 - 0.16 * corner).multiply(half);
    position.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function orientation(placement: ToothPlacement): { quaternion: Quaternion; mirrored: boolean } {
  const { x, y, z, mirrored } = basis(placement);
  const matrix = new Matrix4().makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z));
  return { quaternion: new Quaternion().setFromRotationMatrix(matrix), mirrored };
}

function offset(origin: Vec3, axis: Vec3, distance: number): Vec3 {
  return [origin[0] + axis[0] * distance, origin[1] + axis[1] * distance, origin[2] + axis[2] * distance];
}

interface ToothLook {
  hidden: boolean;
  faces: string[];
  // Raíz solo cuando dice algo (endodoncia); null la oculta.
  root: string | null;
  implant: string | null;
  opacity: number;
}

// Cómo se ve cada pieza según sus hallazgos y la vista.
function dimUnlessFocused(look: ToothLook, tooth: number, focus: number | null): ToothLook {
  return focus === null || tooth === focus ? look : { ...look, opacity: Math.min(look.opacity, 0.22) };
}

function lookFor(
  placement: ToothPlacement,
  findings: readonly Finding[],
  view: MouthView,
  palette: Palette,
  mirrored: boolean,
): ToothLook {
  const clinical = view === 'clinical';
  const status = (finding: Finding) => (isPending(finding.status) ? palette.pending : palette.done);
  const own = findings.filter((finding) => finding.tooth === placement.tooth);
  const base: string = clinical ? MATERIAL.enamelClinical : MATERIAL.enamel;
  const faces: string[] = BOX_FACES.map(() => base);
  let root: string | null = null;
  let implant: string | null = null;
  let opacity = 1;
  let hidden = false;

  for (const finding of own) {
    if (finding.scope === 'surface') {
      // En la caja, mesial y distal se invierten si la base quedó reflejada.
      const surface =
        mirrored && (finding.surface === 'mesial' || finding.surface === 'distal')
          ? finding.surface === 'mesial'
            ? 'distal'
            : 'mesial'
          : finding.surface;
      const index = BOX_FACES.indexOf(surface);
      faces[index] = clinical ? status(finding) : finding.condition === 'caries' ? MATERIAL.caries : MATERIAL.resin;
      continue;
    }
    switch (finding.condition) {
      case 'missing':
        hidden = true;
        break;
      case 'crown':
        for (let i = 0; i < faces.length; i++)
          if (BOX_FACES[i] !== 'cervical') faces[i] = clinical ? status(finding) : MATERIAL.porcelain;
        break;
      case 'root_canal':
        root = clinical ? status(finding) : MATERIAL.root;
        break;
      case 'implant':
        hidden = false;
        implant = clinical ? status(finding) : MATERIAL.metal;
        if (!clinical) for (let i = 0; i < faces.length; i++) faces[i] = MATERIAL.porcelain;
        break;
      case 'extraction':
        if (clinical) {
          opacity = 0.45;
          for (let i = 0; i < faces.length; i++) faces[i] = status(finding);
        }
        break;
    }
  }
  // Un implante devuelve la pieza aunque esté marcada como ausente.
  if (own.some((finding) => finding.scope === 'tooth' && finding.condition === 'implant')) hidden = false;
  return { hidden, faces, root, implant, opacity };
}

function Tooth({
  placement,
  look,
  quaternion,
}: {
  placement: ToothPlacement;
  look: ToothLook;
  quaternion: Quaternion;
}) {
  const size = CROWN_SIZE[placement.type];
  const crown = useMemo(() => crownGeometry(size.width, size.height, size.depth), [size]);
  const rootLength = ROOT_LENGTH[placement.type];
  const root = useMemo(() => new ConeGeometry(size.width * 0.32, rootLength, 12), [size, rootLength]);
  const screw = useMemo(
    () => new CylinderGeometry(size.width * 0.2, size.width * 0.16, rootLength * 0.8, 14),
    [size, rootLength],
  );
  // La opacidad no se fija al dibujar: se acerca cuadro a cuadro a la que
  // toca, así resaltar o soltar una pieza se ve como un fundido (inmediato con
  // movimiento reducido). Un material solo es transparente mientras le hace
  // falta (resaltado o en pleno fundido): dibujar transparencias cuesta más, y
  // sin GPU se nota. Al cambiarlo se marca needsUpdate para que three.js lo
  // recompile.
  const materials = useRef<(MeshStandardMaterial | null)[]>([]);
  const blend = (material: MeshStandardMaterial) => {
    const transparent = material.opacity < 1;
    if (material.transparent === transparent) return;
    material.transparent = transparent;
    material.needsUpdate = true;
  };
  const invalidate = useThree((state) => state.invalidate);
  const reduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  useEffect(() => invalidate(), [look.opacity, invalidate]);
  useFrame(() => {
    let moving = false;
    for (const material of materials.current) {
      if (!material) continue;
      const delta = look.opacity - material.opacity;
      if (Math.abs(delta) < 0.01) material.opacity = look.opacity;
      else {
        material.opacity += reduced ? delta : delta * 0.18;
        moving = true;
      }
      blend(material);
    }
    if (moving) invalidate();
  });
  const keep = (slot: number) => (material: MeshStandardMaterial | null) => {
    // Al crearse arranca con la opacidad que toca, sin fundido.
    if (material && materials.current[slot] !== material) {
      material.opacity = look.opacity;
      blend(material);
    }
    materials.current[slot] = material;
  };
  if (look.hidden) return null;
  const crownCenter = offset(placement.position, placement.occlusal, size.height / 2);
  const rootCenter = offset(placement.position, placement.occlusal, -rootLength / 2);
  return (
    <group>
      <mesh geometry={crown} position={crownCenter} quaternion={quaternion}>
        {look.faces.map((color, index) => (
          <meshStandardMaterial
            key={index}
            ref={keep(index)}
            attach={`material-${index}`}
            color={new Color(color)}
            roughness={0.45}
          />
        ))}
      </mesh>
      {look.implant ? (
        <mesh geometry={screw} position={rootCenter} quaternion={quaternion}>
          <meshStandardMaterial
            ref={keep(BOX_FACES.length)}
            color={new Color(look.implant)}
            metalness={0.6}
            roughness={0.35}
          />
        </mesh>
      ) : look.root ? (
        // El cono apunta hacia afuera de la mordida (rotado 180° respecto a +y).
        <mesh
          geometry={root}
          position={rootCenter}
          quaternion={quaternion.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI))}
        >
          <meshStandardMaterial ref={keep(BOX_FACES.length)} color={new Color(look.root)} roughness={0.7} />
        </mesh>
      ) : null}
    </group>
  );
}

// Distancia de la cámara según la proporción del recuadro: la boca es más ancha
// que alta, así que en un recuadro angosto (celular) la cámara se aleja hasta
// que entra completa. Pensada para una proporción de 1,55 o más ancha.
const CAMERA = [0, 16, 108] as const;
const FIT_ASPECT = 1.55;
const TARGET = new Vector3(0, 0, -8);
const MIN_DISTANCE = 55;
const MAX_DISTANCE = 220;
// Inclinación de la vista de frente (ángulo polar de la cámara inicial).
const FRONT_PHI = new Spherical().setFromVector3(new Vector3(...CAMERA).sub(TARGET)).phi;

// Dónde mira cada pieza, para girar la cámara hacia ella.
const FACING = new Map(placeTeeth().map((placement) => [placement.tooth, placement]));

// Ángulos rápidos: de frente, de cada lado (del paciente) y desde arriba.
export type CameraPreset = 'front' | 'right' | 'left' | 'top';
const PRESETS: Record<CameraPreset, { theta: number; phi: number }> = {
  front: { theta: 0, phi: FRONT_PHI },
  // El lado derecho del paciente queda a la izquierda de quien mira (-x).
  right: { theta: -MathUtils.degToRad(75), phi: FRONT_PHI },
  left: { theta: MathUtils.degToRad(75), phi: FRONT_PHI },
  top: { theta: 0, phi: MathUtils.degToRad(22) },
};

// Lo que la pantalla puede pedirle a la cámara.
export interface MouthCamera {
  zoom: (factor: number) => void;
  reset: () => void;
  preset: (preset: CameraPreset) => void;
  // Gira hasta dejar de frente la cara vestibular de esa pieza.
  face: (tooth: number) => void;
}

// Lectura para mostrar: giro e inclinación en grados respecto del frente, y
// zoom en porcentaje de la distancia inicial.
export interface CameraReadout {
  turn: number;
  tilt: number;
  zoom: number;
}

type Controls = ComponentRef<typeof OrbitControls>;

// Encuadre inicial, controles por botones y lectura del ángulo. Los cambios
// pedidos se animan unos cuadros (inmediatos con movimiento reducido).
function CameraRig({
  controls,
  changed,
  cameraRef,
  onCamera,
  closeness = 1,
}: {
  controls: { current: Controls | null };
  // Los controles avisan aquí cuando la cámara se mueve al arrastrar.
  changed: { current: (() => void) | null };
  cameraRef?: Ref<MouthCamera | null>;
  onCamera?: (readout: CameraReadout) => void;
  closeness?: number;
}) {
  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);
  const { width, height } = useThree((state) => state.size);
  const base = useRef(new Vector3(...CAMERA).distanceTo(TARGET));
  const goal = useRef<Spherical | null>(null);
  const last = useRef('');

  const current = () => new Spherical().setFromVector3(camera.position.clone().sub(TARGET));
  const report = () => {
    if (!onCamera) return;
    const spherical = current();
    const readout = {
      turn: Math.round(MathUtils.radToDeg(spherical.theta)),
      tilt: Math.round(MathUtils.radToDeg(FRONT_PHI - spherical.phi)),
      zoom: Math.round((base.current / spherical.radius) * 100),
    };
    const key = `${readout.turn}|${readout.tilt}|${readout.zoom}`;
    if (key === last.current) return;
    last.current = key;
    onCamera(readout);
  };
  const reportRef = useRef(report);
  reportRef.current = report;
  changed.current = () => reportRef.current();

  useEffect(() => {
    const aspect = width / Math.max(1, height);
    const scale = Math.max(1, FIT_ASPECT / aspect) / closeness;
    camera.position.set(CAMERA[0] * scale, CAMERA[1] * scale, CAMERA[2] * scale);
    camera.updateProjectionMatrix();
    base.current = camera.position.distanceTo(TARGET);
    controls.current?.update();
    reportRef.current();
    invalidate();
  }, [camera, width, height, controls, invalidate, closeness]);

  const go = (next: Spherical) => {
    const reduced = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      camera.position.setFromSpherical(next).add(TARGET);
      controls.current?.update();
      reportRef.current();
    } else {
      goal.current = next;
    }
    invalidate();
  };

  useImperativeHandle(cameraRef, () => ({
    zoom: (factor) => {
      const next = (goal.current ?? current()).clone();
      next.radius = MathUtils.clamp(next.radius / factor, MIN_DISTANCE, MAX_DISTANCE);
      go(next);
    },
    reset: () => go(new Spherical(base.current, PRESETS.front.phi, PRESETS.front.theta)),
    preset: (preset) => go(new Spherical(current().radius, PRESETS[preset].phi, PRESETS[preset].theta)),
    face: (tooth) => {
      const placement = FACING.get(tooth);
      if (!placement) return;
      // Ángulo de la cara vestibular alrededor del eje vertical, con el mismo
      // tope que las vistas de lado: las muelas se ven de costado.
      const limit = Math.abs(PRESETS.left.theta);
      const theta = MathUtils.clamp(Math.atan2(placement.buccal[0], placement.buccal[2]), -limit, limit);
      go(new Spherical(current().radius, FRONT_PHI, theta));
    },
  }));

  useFrame(() => {
    const target = goal.current;
    if (!target) return;
    const now = current();
    const step = (from: number, to: number) => from + (to - from) * 0.2;
    const next = new Spherical(
      step(now.radius, target.radius),
      step(now.phi, target.phi),
      step(now.theta, target.theta),
    );
    const done =
      Math.abs(next.radius - target.radius) < 0.2 &&
      Math.abs(next.phi - target.phi) < 0.002 &&
      Math.abs(next.theta - target.theta) < 0.002;
    camera.position.setFromSpherical(done ? target : next).add(TARGET);
    controls.current?.update();
    reportRef.current();
    if (done) goal.current = null;
    invalidate();
  });

  return null;
}

// Punto de una pieza en la pantalla, en píxeles CSS desde la esquina superior
// izquierda del lienzo. Sirve para dibujar etiquetas fuera del 3D (portada).
export interface ToothAnchor {
  x: number;
  y: number;
  // La cara vestibular mira hacia la cámara. Si no (vista desde atrás), quien
  // dibuja la etiqueta oculta su línea: apuntaría a algo que no se ve.
  facing: boolean;
}

export interface MouthAnchors {
  teeth: readonly number[];
  // Se llama en cada cuadro dibujado: quien lo usa mueve sus elementos sin
  // pasar por React, para no renderizar 60 veces por segundo.
  onFrame: (points: ReadonlyMap<number, ToothAnchor>) => void;
}

// Proyecta el centro de la cara vestibular de cada pieza pedida. Va dentro del
// grupo de la boca: su matriz ya incluye el vaivén.
function Anchors({ anchors, placements }: { anchors: MouthAnchors; placements: readonly ToothPlacement[] }) {
  const root = useRef<Group>(null);
  const { camera, size, invalidate } = useThree();
  // Con frameloop "demand": al cambiar las piezas pedidas hay que dibujar un
  // cuadro para que quien escucha reciba sus posiciones.
  useEffect(() => invalidate(), [anchors, invalidate]);
  const local = useMemo(() => {
    const points = new Map<number, { point: Vector3; normal: Vector3 }>();
    for (const placement of placements) {
      const crown = CROWN_SIZE[placement.type];
      const center = offset(placement.position, placement.occlusal, crown.height / 2);
      points.set(placement.tooth, {
        point: new Vector3(...offset(center, placement.buccal, crown.depth / 2)),
        normal: new Vector3(...placement.buccal),
      });
    }
    return points;
  }, [placements]);
  const scratch = useMemo(() => new Vector3(), []);
  const normal = useMemo(() => new Vector3(), []);
  const toCamera = useMemo(() => new Vector3(), []);
  useFrame(() => {
    if (!root.current) return;
    const out = new Map<number, ToothAnchor>();
    for (const tooth of anchors.teeth) {
      const entry = local.get(tooth);
      if (!entry) continue;
      scratch.copy(entry.point).applyMatrix4(root.current.matrixWorld);
      normal.copy(entry.normal).transformDirection(root.current.matrixWorld);
      toCamera.copy(camera.position).sub(scratch).normalize();
      // Con un margen: desde arriba la cara vestibular queda casi de canto y
      // la pieza se sigue viendo.
      const facing = normal.dot(toCamera) > -0.2;
      scratch.project(camera);
      out.set(tooth, { x: ((scratch.x + 1) / 2) * size.width, y: ((1 - scratch.y) / 2) * size.height, facing });
    }
    anchors.onFrame(out);
  });
  return <group ref={root} />;
}

// Vaivén suave de la boca (portada): unos 12° a cada lado, siempre de frente,
// así nunca sale del encuadre como con un giro completo.
function Sway({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.rotation.y = enabled ? Math.sin(clock.elapsedTime * 0.3) * 0.22 : 0;
  });
  return <group ref={ref}>{children}</group>;
}

// Boca completa en 3D a partir de los mismos hallazgos que el 2D. Dibuja solo
// cuando algo cambia (frameloop "demand"): no gasta batería quieta.
// focusTooth (modo presentación): esa pieza se ve normal y las demás se
// atenúan, para que el paciente ubique el tratamiento del paso actual.
export function Mouth3D({
  findings,
  view,
  label,
  focusTooth = null,
  sway = false,
  limited = false,
  cameraRef,
  onCamera,
  anchors,
  closeness,
}: {
  findings: readonly Finding[];
  view: MouthView;
  label: string;
  focusTooth?: number | null;
  // Vaivén lento (portada). Mientras se mueve dibuja cada cuadro; quieto, solo
  // al cambiar algo. Quien lo usa lo apaga con movimiento reducido.
  sway?: boolean;
  // Giro acotado (portada): se puede mover un poco, pero la boca siempre queda
  // de frente y no se puede poner de lado.
  limited?: boolean;
  // Botones de la pantalla (zoom, ángulos) y lectura del ángulo actual.
  cameraRef?: Ref<MouthCamera | null>;
  onCamera?: (readout: CameraReadout) => void;
  // Dónde queda cada pieza en la pantalla, cuadro a cuadro (etiquetas).
  anchors?: MouthAnchors;
  // Más cerca que el encuadre por defecto (1): la portada llena su escena.
  closeness?: number;
}) {
  const palette = useThemePalette();
  const controls = useRef<Controls | null>(null);
  const changed = useRef<(() => void) | null>(null);
  const placements = useMemo(() => placeTeeth(), []);
  const oriented = useMemo(
    () => placements.map((placement) => ({ placement, ...orientation(placement) })),
    [placements],
  );
  const shown = useMemo(() => findingsForView(findings, view), [findings, view]);

  return (
    <Canvas
      frameloop={sway ? 'always' : 'demand'}
      dpr={[1, 1.5]}
      // De frente y un poco arriba: se ven las caras vestibulares de las dos
      // arcadas; girando se ven las oclusales.
      camera={{ position: [...CAMERA], fov: 32, near: 1, far: 500 }}
      aria-label={label}
      role="img"
      gl={{ antialias: true }}
    >
      <ambientLight intensity={0.85} />
      <directionalLight position={[20, 60, 50]} intensity={1.6} />
      <directionalLight position={[-30, -20, 40]} intensity={0.5} />
      <CameraRig
        controls={controls}
        changed={changed}
        cameraRef={cameraRef}
        onCamera={onCamera}
        closeness={closeness}
      />
      <Sway enabled={sway}>
        <group position={[0, 0, 18]}>
          {oriented.map(({ placement, quaternion, mirrored }) => (
            <Tooth
              key={placement.tooth}
              placement={placement}
              quaternion={quaternion}
              look={dimUnlessFocused(lookFor(placement, shown, view, palette, mirrored), placement.tooth, focusTooth)}
            />
          ))}
          {anchors ? <Anchors anchors={anchors} placements={placements} /> : null}
        </group>
      </Sway>
      <OrbitControls
        ref={controls}
        enablePan={false}
        minDistance={MIN_DISTANCE}
        maxDistance={MAX_DISTANCE}
        target={[TARGET.x, TARGET.y, TARGET.z]}
        // Al arrastrar: la lectura sigue a la cámara.
        onChange={() => changed.current?.()}
        maxPolarAngle={limited ? Math.PI * 0.56 : Math.PI * 0.8}
        minPolarAngle={limited ? Math.PI * 0.38 : 0}
        minAzimuthAngle={limited ? -0.5 : -Infinity}
        maxAzimuthAngle={limited ? 0.5 : Infinity}
        enableZoom={!limited}
      />
    </Canvas>
  );
}
