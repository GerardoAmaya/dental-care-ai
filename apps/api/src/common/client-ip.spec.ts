import { clientIp } from './client-ip.js';

const SECRET = 's'.repeat(32);

describe('clientIp', () => {
  it('sin llave configurada usa la IP del socket e ignora las cabeceras', () => {
    expect(clientIp({ ip: '10.0.0.1', headers: { 'x-client-ip': '1.2.3.4', 'x-proxy-key': SECRET } }, null)).toBe(
      '10.0.0.1',
    );
  });

  it('cree la IP del proxy solo con la llave correcta', () => {
    expect(clientIp({ ip: '10.0.0.1', headers: { 'x-client-ip': '1.2.3.4', 'x-proxy-key': SECRET } }, SECRET)).toBe(
      '1.2.3.4',
    );
    expect(
      clientIp({ ip: '10.0.0.1', headers: { 'x-client-ip': '1.2.3.4', 'x-proxy-key': 'x'.repeat(32) } }, SECRET),
    ).toBe('10.0.0.1');
    expect(clientIp({ ip: '10.0.0.1', headers: { 'x-client-ip': '1.2.3.4' } }, SECRET)).toBe('10.0.0.1');
  });

  it('descarta valores que no son una IP', () => {
    expect(
      clientIp({ ip: '10.0.0.1', headers: { 'x-client-ip': 'evil, 1.2.3.4', 'x-proxy-key': SECRET } }, SECRET),
    ).toBe('10.0.0.1');
  });
});
