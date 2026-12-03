import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { controleerWpPlugin, wpPluginVersie, wpPluginZip } from '../src/wpzip.ts';

const BRON = join(import.meta.dirname, '../../../wordpress-plugin/qbicle');
const kopie = () => {
  const d = mkdtempSync(join(tmpdir(), 'wpzip-'));
  cpSync(BRON, d, { recursive: true });
  return d;
};
const wijzig = (d: string, f: string, van: string | RegExp, naar: string) => writeFileSync(join(d, f), readFileSync(join(d, f), 'utf8').replace(van, naar));

describe('WordPress-plug-in: zip en controle', () => {
  it('de plug-in in de repo doorstaat de controle; versie overal gelijk', () => {
    expect(controleerWpPlugin(BRON)).toEqual([]);
    expect(wpPluginVersie(BRON)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('vindt versieverschillen, debuguitvoer, ontbrekende nonce en opties die niet opgeruimd worden', () => {
    const d = kopie();
    wijzig(d, 'readme.txt', /Stable tag: .*/, 'Stable tag: 9.9.9');
    wijzig(d, 'qbicle.php', "check_admin_referer('qbicle_nu');", '');
    wijzig(d, 'signalen.php', '<?php', "<?php\nvar_dump(1);");
    wijzig(d, 'uninstall.php', "delete_option('qbicle_botbezoeken');", '');
    const fout = controleerWpPlugin(d);
    expect(fout).toContain(`Stable tag in readme.txt is niet ${wpPluginVersie(BRON)}`);
    expect(fout).toContain('qbicle.php: admin_post_qbicle_nu zonder nonce');
    expect(fout).toContain('signalen.php: var_dump');
    expect(fout).toContain('uninstall.php ruimt optie qbicle_botbezoeken niet op');
  });

  it('verborgen bestanden (zoals .DS_Store van een Mac) komen niet in de zip', () => {
    const d = kopie();
    writeFileSync(join(d, '.DS_Store'), 'x');
    const tekst = Buffer.from(wpPluginZip(d)).toString('latin1');
    expect(tekst).toContain('qbicle/qbicle.php');
    expect(tekst).not.toContain('.DS_Store');
  });
});
