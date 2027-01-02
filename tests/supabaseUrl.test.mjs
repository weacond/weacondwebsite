import test from "node:test";
import assert from "node:assert/strict";

const { sanitizeSupabaseUrl } = await import("../lib/supabase.js");

// 干净 URL 原样返回
test("clean URL passes through unchanged", () => {
  assert.equal(
    sanitizeSupabaseUrl("https://vgnkilsgytghntdnktaj.supabase.co"),
    "https://vgnkilsgytghntdnktaj.supabase.co",
  );
});

// 服务后缀必须剥离，否则 supabase-js 拼错路径 → PostgREST 404 PGRST125
test("service suffixes are stripped", () => {
  for (const suffix of [
    "/rest/v1",
    "/auth/v1",
    "/storage/v1",
    "/realtime/v1",
  ]) {
    assert.equal(
      sanitizeSupabaseUrl(`https://x.supabase.co${suffix}`),
      "https://x.supabase.co",
      `suffix ${suffix} should be stripped`,
    );
  }
});

// 尾斜杠与空白归一化
test("trailing slashes and whitespace normalized", () => {
  assert.equal(
    sanitizeSupabaseUrl("  https://x.supabase.co/  "),
    "https://x.supabase.co",
  );
  assert.equal(
    sanitizeSupabaseUrl("https://x.supabase.co/rest/v1/"),
    "https://x.supabase.co",
  );
});

// 空值透传（调用方另有 !url 守卫）
test("empty values pass through", () => {
  assert.equal(sanitizeSupabaseUrl(""), "");
  assert.equal(sanitizeSupabaseUrl(undefined), undefined);
});