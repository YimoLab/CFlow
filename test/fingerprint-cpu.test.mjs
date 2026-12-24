// 7e5c261：cpuCount 是明文上传的，必须对齐 CLI 的 os.cpus().length（逻辑处理器数），
// 不能填物理核心数——cpuModel 与 cpuCount 都是明文，可被服务端交叉核对。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateFingerprint } from '../src/protocol/fingerprint.mjs';

const EXPECTED_THREADS = {
  '12th Gen Intel(R) Core(TM) i7-12650H': 16,
  '12th Gen Intel(R) Core(TM) i5-12400F': 12,
  '12th Gen Intel(R) Core(TM) i9-12900K': 24,
  '13th Gen Intel(R) Core(TM) i7-13700K': 24,
  '13th Gen Intel(R) Core(TM) i5-13600K': 20,
  '13th Gen Intel(R) Core(TM) i9-13900K': 32,
  'Intel(R) Core(TM) Ultra 7 155H': 22,
  'Intel(R) Core(TM) Ultra 9 285H': 16,
  'Intel(R) Core(TM) i9-14900K': 32,
  'Intel(R) Core(TM) i7-14700K': 28,
  'AMD Ryzen 7 7800X3D': 16,
  'AMD Ryzen 9 7950X': 32,
  'AMD Ryzen 5 7600': 12,
  'AMD Ryzen 9 7900X': 24,
  'AMD Ryzen 7 5800X3D': 16,
};

test('7e5c261 cpuCount 是逻辑处理器数（os.cpus().length），且与 cpuModel 自洽', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const c = generateFingerprint('probe_' + i).components;
    const expected = EXPECTED_THREADS[c.cpuModel];
    assert.notEqual(expected, undefined, 'cpuModel 必须在已知表内：' + c.cpuModel);
    assert.equal(c.cpuCount, expected, `${c.cpuModel} 的 cpuCount 应为逻辑处理器数 ${expected}`);
    seen.add(c.cpuModel);
  }
  assert.equal(seen.size, 15, '应覆盖全部 15 个型号');
});
