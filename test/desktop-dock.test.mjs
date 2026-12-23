// macOS 程序坞回归:关窗只是隐藏,点程序坞图标走 app 的 activate 事件,
// 主进程必须监听它并把隐藏/最小化的窗口重新调出来。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mainSrc = readFileSync(new URL('../desktop/main.cjs', import.meta.url), 'utf8');

test('desktop main:app activate 时恢复主窗口(macOS 程序坞)', () => {
  const handler = mainSrc.match(/app\.on\('activate',[\s\S]*?\n\}\);/);
  assert.ok(handler, '应注册 app.on(\'activate\')');
  assert.match(handler[0], /showWindow\(trayCtx\.uiHost, trayCtx\.port\)/);
});

test('desktop main:showWindow 恢复最小化的窗口', () => {
  const fn = mainSrc.match(/function showWindow[\s\S]*?\n\}/)[0];
  assert.match(fn, /if \(win\.isMinimized\(\)\) win\.restore\(\)/);
  assert.match(fn, /if \(!win\.isVisible\(\)\) win\.show\(\)/);
});
