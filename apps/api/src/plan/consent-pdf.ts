import { createHash, generateKeyPairSync } from 'node:crypto';
import { plainAddPlaceholder } from '@signpdf/placeholder-plain';
import { SignPdf } from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';
import { formatCents, surfaceName, type FindingKey, type Locale, type Treatment } from '@dental/shared';
import forge from 'node-forge';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

// Textos del consentimiento. Fijos y versionados: el PDF dice qué versión
// firmó el paciente. Un texto real lo redacta la clínica con su asesoría legal.
export const CONSENT_VERSION = '2026-11-30';

const TEXT: Record<
  Locale,
  {
    title: string;
    clinic: string;
    patient: string;
    stage: string;
    total: string;
    body: string[];
    signed: string;
    integrity: string;
    treatments: Record<Treatment, string>;
    surfaces: Record<string, string>;
    tooth: string;
  }
> = {
  es: {
    title: 'Consentimiento informado',
    clinic: 'Clínica',
    patient: 'Paciente',
    stage: 'Etapa',
    total: 'Total de la etapa',
    body: [
      'Declaro que la dentista me explicó los tratamientos de esta etapa, por qué los necesito, qué alternativas tengo y qué pasa si no me los hago.',
      'Entiendo que todo tratamiento tiene riesgos, como sensibilidad, dolor o inflamación pasajeros, y que pueden aparecer hallazgos que cambien el plan; en ese caso se me explicará y se pedirá de nuevo mi consentimiento.',
      'Acepto el precio indicado para esta etapa. Puedo retirar este consentimiento antes de que empiece el tratamiento.',
    ],
    signed: 'Firmado por',
    integrity:
      'Documento sellado electrónicamente por la clínica. Cualquier cambio posterior invalida el sello. Datos de ejemplo de un proyecto de portafolio.',
    treatments: {
      resin: 'Resina',
      sealant: 'Sellante',
      root_canal: 'Endodoncia',
      crown: 'Corona',
      extraction: 'Extracción',
      implant: 'Implante',
    },
    surfaces: {
      occlusal: 'oclusal',
      incisal: 'incisal',
      mesial: 'mesial',
      distal: 'distal',
      buccal: 'vestibular',
      lingual: 'lingual',
      palatal: 'palatino',
    },
    tooth: 'pieza',
  },
  en: {
    title: 'Informed consent',
    clinic: 'Clinic',
    patient: 'Patient',
    stage: 'Stage',
    total: 'Stage total',
    body: [
      'I confirm the dentist explained the treatments in this stage, why I need them, what alternatives I have and what happens if I do not have them.',
      'I understand every treatment carries risks, such as temporary sensitivity, pain or swelling, and that new findings may change the plan; if so, it will be explained to me and my consent asked again.',
      'I accept the price shown for this stage. I can withdraw this consent before the treatment starts.',
    ],
    signed: 'Signed by',
    integrity:
      'Electronically sealed by the clinic. Any later change invalidates the seal. Sample data from a portfolio project.',
    treatments: {
      resin: 'Filling',
      sealant: 'Sealant',
      root_canal: 'Root canal',
      crown: 'Crown',
      extraction: 'Extraction',
      implant: 'Implant',
    },
    surfaces: {
      occlusal: 'occlusal',
      incisal: 'incisal',
      mesial: 'mesial',
      distal: 'distal',
      buccal: 'buccal',
      lingual: 'lingual',
      palatal: 'palatal',
    },
    tooth: 'tooth',
  },
};

export interface ConsentInput {
  locale: Locale;
  clinicName: string;
  patientName: string;
  stageName: string;
  items: { key: FindingKey; treatment: Treatment; priceCents: number }[];
  totalCents: number;
  signerName: string;
  signature: Buffer;
  signedAt: Date;
  ip: string | null;
}

// Certificado autofirmado para desarrollo y pruebas (en producción, el de la
// clínica desde Secret Manager). Se genera una vez por proceso.
let devCertificate: Buffer | null = null;
export function developmentCertificate(): Buffer {
  if (devCertificate) return devCertificate;
  // Llave con la criptografía nativa de Node (milisegundos); forge solo arma
  // el certificado y el PKCS#12.
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const keys = {
    privateKey: forge.pki.privateKeyFromPem(privateKey),
    publicKey: forge.pki.publicKeyFromPem(publicKey),
  };
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 3600_000);
  const subject = [
    { name: 'commonName', value: 'Dental Care AI (desarrollo)' },
    { name: 'organizationName', value: 'Dental Care AI' },
    { name: 'countryName', value: 'SV' },
  ];
  cert.setSubject(subject);
  cert.setIssuer(subject);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], '', { algorithm: '3des' });
  devCertificate = Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
  return devCertificate;
}

// Helvetica estándar escribe solo WinAnsi (Latin-1 y unos signos más). Un
// nombre con otro alfabeto hacía fallar la firma (revisión de seguridad del 30
// de noviembre de 2026): se quitan las tildes que la fuente no tiene y lo que
// siga sin poderse escribir pasa a "?".
const WIN_ANSI_EXTRA = new Set([...'€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ']);
function winAnsiChar(char: string): boolean {
  const code = char.codePointAt(0)!;
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || WIN_ANSI_EXTRA.has(char);
}
export function toWinAnsi(text: string): string {
  return [...text.normalize('NFC')]
    .map((char) => {
      if (winAnsiChar(char)) return char;
      const base = char.normalize('NFD').replace(/\p{Mn}/gu, '');
      return base && [...base].every(winAnsiChar) ? base : '?';
    })
    .join('');
}

// Texto para el diccionario de la firma: ASCII sin paréntesis ni barras, que
// son delimitadores de cadena en PDF.
function pdfLiteral(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/[^\x20-\x7e]|[()\\]/g, '')
    .trim();
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Arma el PDF del consentimiento y lo sella con PAdES (docs/adr/0008).
// Devuelve el PDF firmado y su huella SHA-256.
export async function buildSignedConsent(
  input: ConsentInput,
  certificate: { p12: Buffer; password: string },
): Promise<{ pdf: Buffer; sha256: string }> {
  const t = TEXT[input.locale];
  input = {
    ...input,
    clinicName: toWinAnsi(input.clinicName),
    patientName: toWinAnsi(input.patientName),
    stageName: toWinAnsi(input.stageName),
    signerName: toWinAnsi(input.signerName),
  };
  const doc = await PDFDocument.create();
  doc.setTitle(`${t.title}: ${input.stageName}`);
  doc.setCreator('Dental Care AI');
  doc.setCreationDate(input.signedAt);
  const page: PDFPage = doc.addPage([595.28, 841.89]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.08, 0.14, 0.13);
  const muted = rgb(0.3, 0.36, 0.34);
  const margin = 56;
  const width = page.getWidth() - margin * 2;
  let y = page.getHeight() - margin;
  const money = (cents: number) => formatCents(cents, input.locale);

  const write = (text: string, options: { font?: PDFFont; size?: number; color?: typeof ink; gap?: number } = {}) => {
    const font = options.font ?? regular;
    const size = options.size ?? 10.5;
    for (const line of wrap(text, font, size, width)) {
      page.drawText(line, { x: margin, y, size, font, color: options.color ?? ink });
      y -= size * 1.45;
    }
    y -= options.gap ?? 0;
  };

  write(t.title, { font: bold, size: 18, gap: 8 });
  write(`${t.clinic}: ${input.clinicName}`);
  write(`${t.patient}: ${input.patientName}`);
  write(`${t.stage}: ${input.stageName}`, { gap: 10 });

  for (const item of input.items) {
    const where =
      item.key.scope === 'surface'
        ? `${t.tooth} ${item.key.tooth}, ${t.surfaces[surfaceName(item.key.tooth, item.key.surface)]}`
        : `${t.tooth} ${item.key.tooth}`;
    const label = `${t.treatments[item.treatment]}, ${where}`;
    const price = money(item.priceCents);
    page.drawText(label, { x: margin, y, size: 10.5, font: regular, color: ink });
    page.drawText(price, {
      x: margin + width - regular.widthOfTextAtSize(price, 10.5),
      y,
      size: 10.5,
      font: regular,
      color: ink,
    });
    y -= 16;
  }
  const total = money(input.totalCents);
  page.drawLine({
    start: { x: margin, y: y + 10 },
    end: { x: margin + width, y: y + 10 },
    color: muted,
    thickness: 0.5,
  });
  y -= 4;
  page.drawText(t.total, { x: margin, y, size: 11, font: bold, color: ink });
  page.drawText(total, { x: margin + width - bold.widthOfTextAtSize(total, 11), y, size: 11, font: bold, color: ink });
  y -= 30;

  for (const paragraph of t.body) write(paragraph, { gap: 6 });
  y -= 10;

  const image = await doc.embedPng(input.signature);
  const scale = Math.min(220 / image.width, 90 / image.height, 1);
  page.drawImage(image, {
    x: margin,
    y: y - image.height * scale,
    width: image.width * scale,
    height: image.height * scale,
  });
  y -= image.height * scale + 16;
  const when = new Intl.DateTimeFormat(input.locale === 'es' ? 'es-SV' : 'en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/El_Salvador',
  }).format(input.signedAt);
  write(`${t.signed}: ${input.signerName}, ${when}${input.ip ? ` (IP ${input.ip})` : ''}`);
  write(`v${CONSENT_VERSION}. ${t.integrity}`, { size: 8.5, color: muted });

  // El marcador de la firma se agrega sobre los bytes del PDF, no sobre el
  // objeto de pdf-lib: así no depende de que las dos librerías compartan la
  // misma copia de pdf-lib.
  const saved = Buffer.from(await doc.save({ useObjectStreams: false }));
  const unsigned = plainAddPlaceholder({
    pdfBuffer: saved,
    reason: t.title,
    contactInfo: pdfLiteral(input.clinicName),
    name: pdfLiteral(input.clinicName),
    location: 'El Salvador',
    signingTime: input.signedAt,
    signatureLength: 8192,
  });
  const signer = new P12Signer(certificate.p12, { passphrase: certificate.password });
  const pdf = await new SignPdf().sign(unsigned, signer, input.signedAt);
  return { pdf, sha256: createHash('sha256').update(pdf).digest('hex') };
}
