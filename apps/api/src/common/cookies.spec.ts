import { readCookie } from './cookies.js';

describe('readCookie', () => {
  it('lee una cookie entre varias', () => {
    expect(readCookie('a=1; dc_access=abc.def; b=2', 'dc_access')).toBe('abc.def');
  });

  it('no confunde prefijos ni falla con valores rotos', () => {
    expect(readCookie('xdc_access=1', 'dc_access')).toBeUndefined();
    expect(readCookie('dc_access=%E0%A4%A', 'dc_access')).toBeUndefined();
    expect(readCookie(undefined, 'dc_access')).toBeUndefined();
  });
});
