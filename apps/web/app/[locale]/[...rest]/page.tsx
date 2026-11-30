import { notFound } from 'next/navigation';

// Cualquier ruta que no existe dentro de un idioma muestra el 404 traducido
// (not-found.tsx) con estado 404.
export default function CatchAll() {
  notFound();
}
