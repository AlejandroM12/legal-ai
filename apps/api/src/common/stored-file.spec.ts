import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { resolveStoredFile } from './stored-file';

describe('resolveStoredFile', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stored-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('usa el directorio actual cuando el archivo se movió', () => {
    mkdirSync(join(dir, 'user-1'));
    writeFileSync(join(dir, 'user-1', 'a.pdf'), 'x');
    const expected = join(dir, 'user-1', 'a.pdf');
    expect(resolveStoredFile('/data/storage/user-1/a.pdf', dir)).toBe(expected);
    expect(resolveStoredFile('storage\\user-1\\a.pdf', dir)).toBe(expected);
    expect(resolveStoredFile(String.raw`C:\old\user-1\a.pdf`, dir)).toBe(
      expected,
    );
  });

  it('conserva la ruta guardada si no está en el directorio actual', () => {
    expect(resolveStoredFile('/otra/ruta/b.pdf', dir)).toBe('/otra/ruta/b.pdf');
  });
});
