import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceSvg = resolve(rootDir, 'src/nodes/Tinybird/tinybird.svg');
const targetSvg = resolve(rootDir, 'dist/nodes/Tinybird/tinybird.svg');

mkdirSync(dirname(targetSvg), { recursive: true });
copyFileSync(sourceSvg, targetSvg);
