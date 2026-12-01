import { describe, expect, it } from 'vitest';
import { toWinAnsi } from './consent-pdf.js';
import { validSignature } from './plan.service.js';

// PNG con solo firma y cabecera IHDR de las dimensiones dadas: basta para la
// validación, que no decodifica nada.
function pngHeader(width: number, height: number): Buffer {
  const header = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
}

describe('firma del consentimiento', () => {
  it('acepta un lienzo normal y rechaza la bomba de dimensiones', () => {
    expect(validSignature(pngHeader(1200, 300))).toBe(true);
    expect(validSignature(pngHeader(8000, 8000))).toBe(false);
    expect(validSignature(pngHeader(0, 300))).toBe(false);
    expect(validSignature(Buffer.from('no soy un png, aunque sea largo, de verdad que no lo soy'))).toBe(false);
  });

  it('deja el texto en lo que Helvetica puede escribir', () => {
    expect(toWinAnsi('Sofía Hernández Peña')).toBe('Sofía Hernández Peña');
    expect(toWinAnsi('Nguyễn Thị Ánh')).toBe('Nguyen Thi Ánh');
    expect(toWinAnsi('Иван 😀')).toBe('???? ?');
  });
});
