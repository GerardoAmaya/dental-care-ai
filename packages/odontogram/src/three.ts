// Visor 3D en su propio punto de entrada: así three.js solo se carga en las
// pantallas que lo importan (con next/dynamic).
export { Mouth3D } from './three/Mouth3D';
export type { CameraPreset, CameraReadout, MouthAnchors, MouthCamera, ToothAnchor } from './three/Mouth3D';
export type { MouthView } from './three/arch';
