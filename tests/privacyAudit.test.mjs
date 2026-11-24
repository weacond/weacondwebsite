// tests/privacyAudit.test.mjs — lib/privacyAudit.js 单元测试
// 隐私证明的核心不变量：本地路径 0 外泄；降级如实标注；绝不谎报。
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEST,
  LOCAL_PATH_REQUESTS,
  CLOUD_FALLBACK_REQUESTS,
  classifyRequest,
  auditPath,
  localPrivacyProof,
  cloudFallbackProof,
  privacyManifest,
} from "../lib/privacyAudit.js";

test("classifyRequest：公共模型二进制不携带用户数据 → 不算外泄", () => {
  const c = classifyRequest(LOCAL_PATH_REQUESTS[0]);
  assert.equal(c.destination, DEST.PUBLIC_MODEL_CDN);
  assert.equal(c.carriesUserData, false);
  assert.equal(c.exfiltrates, false);
  assert.equal(c.severity, 0);
});

test("classifyRequest：携带用户数据 + 第三方 → 最严重外泄(severity 3)", () => {
  const c = classifyRequest({ id: "x", destination: DEST.THIRD_PARTY, carriesUserData: true });
  assert.equal(c.exfiltrates, true);
  assert.equal(c.severity, 3);
});

test("classifyRequest：携带用户数据 + 自有服务 → 外泄但非第三方(severity 2)", () => {
  const c = classifyRequest({ id: "y", destination: DEST.OWN_SERVICE, carriesUserData: true });
  assert.equal(c.exfiltrates, true);
  assert.equal(c.severity, 2);
  assert.notEqual(c.destination, DEST.THIRD_PARTY);
});

test("classifyRequest：未知去向 fail-closed(按最严重)", () => {
  const c = classifyRequest({ id: "z", destination: "evil.example.com", carriesUserData: true });
  assert.equal(c.exfiltrates, true);
  assert.equal(c.severity, 3); // 未知去向按第三方级处理
});

test("auditPath：本地路径 0 外泄、0 第三方", () => {
  const a = auditPath(LOCAL_PATH_REQUESTS);
  assert.equal(a.total, 1);
  assert.equal(a.exfiltratingCount, 0);
  assert.equal(a.anyThirdParty, false);
  assert.equal(a.maxSeverity, 0);
});

test("auditPath：一条漏数据路径被正确标记", () => {
  const leaky = [{ id: "leak", destination: DEST.THIRD_PARTY, carriesUserData: true }];
  const a = auditPath(leaky);
  assert.equal(a.exfiltratingCount, 1);
  assert.equal(a.anyThirdParty, true);
  assert.equal(a.maxSeverity, 3);
});

test("localPrivacyProof：出具 0 外泄证明且 anyThirdParty=false", () => {
  const p = localPrivacyProof();
  assert.equal(p.path, "local");
  assert.equal(p.exfiltratingCount, 0);
  assert.equal(p.anyThirdParty, false);
  assert.match(p.statement, /0 字节|0 bytes/);
});

test("localPrivacyProof：拒绝谎报——本地路径出现用户数据外泄时抛错", () => {
  const saved = LOCAL_PATH_REQUESTS;
  try {
    // 篡改本地路径：注入一条携带用户数据的请求 → 证明必须失败，绝不谎报 0 外泄。
    Object.defineProperty(LOCAL_PATH_REQUESTS, "length", { value: 2, writable: true });
    LOCAL_PATH_REQUESTS.push({ id: "injected", destination: DEST.OWN_SERVICE, carriesUserData: true });
    assert.throws(() => localPrivacyProof(), /拒绝出具|外泄/);
  } finally {
    // 还原
    const L = saved;
    for (let i = LOCAL_PATH_REQUESTS.length - 1; i >= 0; i--) LOCAL_PATH_REQUESTS.splice(i, 1);
    LOCAL_PATH_REQUESTS.push(L[0]);
    Object.defineProperty(LOCAL_PATH_REQUESTS, "length", { value: 1 });
  }
});

test("cloudFallbackProof：如实标注 1 外泄、0 第三方", () => {
  const p = cloudFallbackProof();
  assert.equal(p.path, "cloud-fallback");
  assert.equal(p.exfiltratingCount, 1);
  assert.equal(p.anyThirdParty, false);
});

test("privacyManifest：双语清单非空且 thirdPartyLeak=false", () => {
  for (const lang of ["zh", "en"]) {
    const m = privacyManifest(lang);
    assert.ok(Array.isArray(m.claims) && m.claims.length >= 3, `${lang} has claims`);
    assert.equal(m.thirdPartyLeak, false, `${lang} no third-party leak`);
    assert.equal(m.local.exfiltratingCount, 0);
  }
});

test("不变量：任意路径 0 第三方 且 本地路径 0 外泄（隐私承诺恒成立）", () => {
  assert.equal(privacyManifest("zh").thirdPartyLeak, false);
  assert.equal(privacyManifest("en").thirdPartyLeak, false);
  assert.equal(localPrivacyProof().exfiltratingCount, 0);
});
