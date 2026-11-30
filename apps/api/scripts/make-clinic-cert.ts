// Genera el certificado de la clínica (PKCS#12, autofirmado) para sellar los
// consentimientos (docs/adr/0008) y lo agrega al .env de la raíz como
// CLINIC_CERT_P12 y CLINIC_CERT_PASSWORD. No imprime ningún valor y no
// sobrescribe un certificado que ya exista. Terraform lo sube a Secret Manager.
// Uso: pnpm --filter @dental/api cert:clinic
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import forge from 'node-forge';

const envPath = path.resolve(import.meta.dirname, '../../../.env');
const current = existsSync(envPath) ? readFileSync(envPath, 'utf8') : '';
if (/^CLINIC_CERT_P12=.+/m.test(current)) {
  console.log('CLINIC_CERT_P12 ya existe en .env: no se cambia.');
  process.exit(0);
}

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 3072,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const cert = forge.pki.createCertificate();
cert.publicKey = forge.pki.publicKeyFromPem(publicKey);
cert.serialNumber = randomBytes(8).toString('hex');
cert.validity.notBefore = new Date();
cert.validity.notAfter = new Date(Date.now() + 3 * 365 * 24 * 3600_000);
const subject = [
  { name: 'commonName', value: 'Dental Care AI, clínica de demostración' },
  { name: 'organizationName', value: 'Dental Care AI' },
  { name: 'countryName', value: 'SV' },
];
cert.setSubject(subject);
cert.setIssuer(subject);
cert.setExtensions([
  { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
  { name: 'extKeyUsage', emailProtection: true },
]);
const key = forge.pki.privateKeyFromPem(privateKey);
cert.sign(key, forge.md.sha256.create());

const password = randomBytes(24).toString('base64url');
const p12 = forge.pkcs12.toPkcs12Asn1(key, [cert], password, { algorithm: 'aes256' });
const base64 = Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary').toString('base64');

appendFileSync(
  envPath,
  `${current.endsWith('\n') || !current ? '' : '\n'}# Certificado de la clínica (generado por cert:clinic)\nCLINIC_CERT_P12=${base64}\nCLINIC_CERT_PASSWORD=${password}\n`,
);
console.log('Certificado agregado a .env (CLINIC_CERT_P12 y CLINIC_CERT_PASSWORD), vigente 3 años.');
