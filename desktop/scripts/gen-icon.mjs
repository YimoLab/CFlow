// 同步桌面应用图标：docs/logo-black/ 是唯一设计源（logo.png / logo.ico / logo.icns 同一套）。
// 注：logo.icns 已按 macOS 图标网格留好透明边距（1024 画布内主体 824px、四周 100px），
// 否则 Dock/Finder 里会被系统铺满整个图标格，看起来比其他应用大一圈。
// 复制到 electron-builder 的 buildResources（build/）：
//   - build/icon.ico   → win.icon / NSIS installer、uninstaller 图标
//   - build/icon.icns  → mac.icon / dmg 图标
//   - build/icon.png   → BrowserWindow、托盘、extraResources icon.png
// 用法：node desktop/scripts/gen-icon.mjs
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const buildDir = join(here, '..', 'build');
const sourceDir = join(here, '..', '..', 'docs', 'logo-black');
const files = ['logo.png', 'logo.ico', 'logo.icns'];

mkdirSync(buildDir, { recursive: true });
for (const name of files) {
  const target = join(buildDir, name === 'logo.png' ? 'icon.png' : name.replace('logo', 'icon'));
  copyFileSync(join(sourceDir, name), target);
  console.log(`copied ${name} -> ${target}`);
}
