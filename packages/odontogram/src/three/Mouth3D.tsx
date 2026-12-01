'use client';

import { isPending, type Finding } from '@dental/shared';
import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { type Group, BoxGeometry, Color, ConeGeometry, CylinderGeometry, Matrix4, Quaternion, Vector3 } from 'three';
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
  if (look.hidden) return null;
  const crownCenter = offset(placement.position, placement.occlusal, size.height / 2);
  const rootCenter = offset(placement.position, placement.occlusal, -rootLength / 2);
  return (
    <group>
      <mesh geometry={crown} position={crownCenter} quaternion={quaternion}>
        {look.faces.map((color, index) => (
          <meshStandardMaterial
            key={index}
            attach={`material-${index}`}
            color={new Color(color)}
            roughness={0.45}
            transparent={look.opacity < 1}
            opacity={look.opacity}
          />
        ))}
      </mesh>
      {look.implant ? (
        <mesh geometry={screw} position={rootCenter} quaternion={quaternion}>
          <meshStandardMaterial color={new Color(look.implant)} metalness={0.6} roughness={0.35} />
        </mesh>
      ) : look.root ? (
        // El cono apunta hacia afuera de la mordida (rotado 180° respecto a +y).
        <mesh
          geometry={root}
          position={rootCenter}
          quaternion={quaternion.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI))}
        >
          <meshStandardMaterial color={new Color(look.root)} roughness={0.7} />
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
function FitCamera() {
  const camera = useThree((state) => state.camera);
  const { width, height } = useThree((state) => state.size);
  useEffect(() => {
    const aspect = width / Math.max(1, height);
    const scale = Math.max(1, FIT_ASPECT / aspect);
    camera.position.set(CAMERA[0] * scale, CAMERA[1] * scale, CAMERA[2] * scale);
    camera.updateProjectionMatrix();
  }, [camera, width, height]);
  return null;
}

// Vaivén suave de la boca (portada): unos 12° a cada lado, siempre de frente,
// así nunca sale del encuadre como con un giro completo.
function Sway({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.rotation.y = enabled ? Math.sin(clock.elapsedTime * 0.45) * 0.22 : 0;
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
}) {
  const palette = useThemePalette();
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
      <FitCamera />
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
        </group>
      </Sway>
      <OrbitControls
        enablePan={false}
        minDistance={55}
        maxDistance={220}
        target={[0, 0, -8]}
        maxPolarAngle={limited ? Math.PI * 0.56 : Math.PI * 0.8}
        minPolarAngle={limited ? Math.PI * 0.38 : 0}
        minAzimuthAngle={limited ? -0.5 : -Infinity}
        maxAzimuthAngle={limited ? 0.5 : Infinity}
        enableZoom={!limited}
      />
    </Canvas>
  );
}
