// scripts/generate-vapid-keys.mjs 的"下一步"指引单测。
// 该脚本在模块顶层 main() 会真生成密钥 + 打印；导入前设 MOCK_TEST 跳过，避免污染测试输出 / 误生成密钥。
// 用动态 import：先设 env 再 import，确保守卫在模块求值时已生效（静态 import 会被 ESM 提升、先于赋值求值）。
process.env.MOCK_TEST = "true";
import test from "node:test";
import assert from "node:assert/strict";

const { nextSteps } = await import("../scripts/generate-vapid-keys.mjs");

test("nextSteps 指向 3 段密钥 + Web Push 开关（与 deploy.yml 白名单对齐）", () => {
  const s = nextSteps();
  assert.match(s, /VAPID_SUBJECT/);
  assert.match(s, /VAPID_PRIVATE_KEY/);
  assert.match(s, /NEXT_PUBLIC_VAPID_PUBLIC_KEY/);
  assert.match(s, /NEXT_PUBLIC_USE_WEB_PUSH/);
});

test("nextSteps 区分构建期 env（VAPID 公钥须烘焙进 bundle）", () => {
  const s = nextSteps();
  assert.match(s, /构建期/);
  assert.match(s, /bundle/i);
});

test("nextSteps 给出验证路径（verify:alerts / verifyAlertsPipeline + token）", () => {
  const s = nextSteps();
  assert.match(s, /verifyAlertsPipeline|verify:alerts/);
  assert.match(s, /ALERTS_CRON_SECRET|--token/);
});

test("nextSteps 不泄漏密钥值（只含 env 名，无 PEM/JWK 明文）", () => {
  const s = nextSteps();
  assert.doesNotMatch(s, /-----BEGIN/);
  assert.doesNotMatch(s, /\"kty\"/);
});