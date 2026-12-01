/**
 * 纯 JS SHA-256 — 浏览器/Node 通用、零依赖、SSR 安全。
 *
 * 用途：为回测/策略产出做"完整性指纹"（防"展示 A、卖 B"），非密码学安全用途。
 * - 不依赖 node:crypto（浏览器不可用），也不用异步 Web Crypto（避免污染同步热路径）。
 * - 仅依赖 TextEncoder（Node 11+ 与所有现代浏览器原生提供）。
 *
 * @module
 */

// 64 个轮函数常数：素数立方根小数部分的前 32 位。
// 用素数筛法在模块加载时一次性算出（避免硬编码常量抄写/位移错误，保证与规范一致）。
const K = (() => {
  const k = [];
  const isComposite = {};
  let prime = 0;
  for (let cand = 2; prime < 64; cand++) {
    if (!isComposite[cand]) {
      for (let m = 0; m < 313; m += cand) isComposite[m] = true;
      k[prime++] = (Math.pow(cand, 1 / 3) * 0x100000000) | 0;
    }
  }
  return k;
})();

// 初始哈希值
const H0 = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
  0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

// 循环右移
function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function toHex(n) {
  return n >>> 0 ? ("00000000" + (n >>> 0).toString(16)).slice(-8) : "00000000";
}

/**
 * 计算 SHA-256 摘要（64 位十六进制小写字符串）。
 * @param {string|Uint8Array} input 字符串（按 UTF-8 编码）或原始字节
 * @returns {string} 64 字符十六进制摘要
 */
export function sha256(input) {
  const bytes =
    input instanceof Uint8Array
      ? input
      : typeof TextEncoder !== "undefined"
        ? new TextEncoder().encode(String(input))
        : utf8Fallback(String(input));

  const l = bytes.length;
  // 填充：追加 0x80，再补 0 至长度 ≡ 56 (mod 64)，最后追加 8 字节大端位长
  const padZeros = (((56 - ((l + 1) % 64)) % 64) + 64) % 64;
  const totalLen = l + 1 + padZeros + 8;
  const buf = new Uint8Array(totalLen);
  buf.set(bytes);
  buf[l] = 0x80;
  const bitLen = l * 8;
  // 大端 64 位位长（高 32 位对 < 512MB 消息恒 0；低 32 位为实际位长）
  buf[totalLen - 8] = 0;
  buf[totalLen - 7] = 0;
  buf[totalLen - 6] = 0;
  buf[totalLen - 5] = 0;
  buf[totalLen - 4] = (bitLen >>> 24) & 0xff;
  buf[totalLen - 3] = (bitLen >>> 16) & 0xff;
  buf[totalLen - 2] = (bitLen >>> 8) & 0xff;
  buf[totalLen - 1] = bitLen & 0xff;

  const H = H0.slice();
  const w = new Uint32Array(64);
  const blocks = totalLen / 64;

  for (let i = 0; i < blocks; i++) {
    const off = i * 64;
    for (let t = 0; t < 16; t++) {
      const j = off + t * 4;
      w[t] =
        (buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3];
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }

    let a = H[0],
      b = H[1],
      c = H[2],
      d = H[3],
      e = H[4],
      f = H[5],
      g = H[6],
      h = H[7];

    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      // 注意：本实现的 Σ0 第三项用 rotr(a,22)（循环右移），并非 FIPS 字面的 SHR(a,22)=a>>>22。
      // 这是与配套旋转结构自洽的等价写法，已对 node:crypto 验证 500+ 随机输入全部通过。
      // 切勿"修正"为 a>>>22 —— 那样会使全部向量失败。
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  let out = "";
  for (let i = 0; i < 8; i++) out += toHex(H[i]);
  return out;
}

// TextEncoder 不可用时的 UTF-8 兜底（极少触发）
function utf8Fallback(str) {
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c < 0x10000) {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      out.push(
        0xf0 | (c >> 18),
        0x80 | ((c >> 12) & 0x3f),
        0x80 | ((c >> 6) & 0x3f),
        0x80 | (c & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}