'use client';

import { MAX_SIGNATURE_BYTES } from '@dental/shared';
import { Button } from '@dental/ui';
import { useTranslations } from 'next-intl';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type PointerEvent } from 'react';
import styles from './plan.module.css';

export interface SignaturePadHandle {
  // PNG del trazo, o null si no hay nada dibujado.
  toPng(): string | null;
}

// Bytes aproximados de un data URL en base64.
const bytesOf = (dataUrl: string) => Math.floor(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);

// PNG del trazo dentro del tope que acepta la API: si un trazo muy cargado se
// pasa, se exporta a la mitad de resolución.
function exportPng(canvas: HTMLCanvasElement): string {
  let png = canvas.toDataURL('image/png');
  for (let scale = 0.5; bytesOf(png) > MAX_SIGNATURE_BYTES && scale >= 0.125; scale /= 2) {
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(canvas.width * scale));
    small.height = Math.max(1, Math.round(canvas.height * scale));
    small.getContext('2d')!.drawImage(canvas, 0, 0, small.width, small.height);
    png = small.toDataURL('image/png');
  }
  return png;
}

function ink(): string {
  return getComputedStyle(document.documentElement).getPropertyValue('--color-signature-ink').trim();
}

// Firma con el dedo o el mouse. Para quien no puede dibujar (teclado, lector
// de pantalla), "Usar mi nombre" escribe el nombre en el recuadro como firma.
export const SignaturePad = forwardRef<
  SignaturePadHandle,
  { name: string; labelId: string; onChange: (signed: boolean) => void }
>(function SignaturePad({ name, labelId, onChange }, ref) {
  const t = useTranslations('PatientPlan');
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [signed, setSigned] = useState(false);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  // Tamaño real del lienzo según el de pantalla, para un trazo nítido. Se mide
  // con ResizeObserver: al montarse, el recuadro puede no tener tamaño todavía.
  // Cambiar el tamaño borra el lienzo, así que la firma se pide de nuevo.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let measured = 0;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      if (width === 0 || Math.round(width) === measured) return;
      measured = Math.round(width);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const context = canvas.getContext('2d')!;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.lineWidth = 2.4;
      context.lineCap = 'round';
      context.lineJoin = 'round';
      context.strokeStyle = ink();
      context.fillStyle = ink();
      setSigned(false);
      onChangeRef.current(false);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  useImperativeHandle(ref, () => ({
    toPng: () => (signed && canvasRef.current ? exportPng(canvasRef.current) : null),
  }));

  function mark(value: boolean) {
    setSigned(value);
    onChange(value);
  }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const context = event.currentTarget.getContext('2d')!;
    const { x, y } = point(event);
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + 0.1, y + 0.1);
    context.stroke();
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const context = event.currentTarget.getContext('2d')!;
    const { x, y } = point(event);
    context.lineTo(x, y);
    context.stroke();
  }

  function end() {
    if (!drawing.current) return;
    drawing.current = false;
    mark(true);
  }

  function clear() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.getContext('2d')!.clearRect(0, 0, canvas.width, canvas.height);
    mark(false);
  }

  function typeName() {
    const canvas = canvasRef.current;
    if (!canvas || !name.trim()) return;
    clear();
    const context = canvas.getContext('2d')!;
    const { width, height } = canvas.getBoundingClientRect();
    context.font = `italic 28px ${getComputedStyle(document.body).fontFamily}`;
    context.textBaseline = 'middle';
    context.fillText(name.trim(), 16, height / 2, width - 32);
    mark(true);
  }

  return (
    <div className={styles.signature}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        role="img"
        aria-labelledby={labelId}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      />
      <div className={styles.actions}>
        <Button variant="ghost" onClick={clear} disabled={!signed}>
          {t('clear')}
        </Button>
        <Button variant="ghost" onClick={typeName} disabled={!name.trim()}>
          {t('typeName')}
        </Button>
      </div>
    </div>
  );
});
