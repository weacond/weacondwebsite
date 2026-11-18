// components/DataSubjectRequestForm.js — 数据主体请求（DSR）自助表单。
// 提交到 /api/privacy-request（lib/privacyRequest.js 为校验/i18n 单一事实源）。
// 设计：无外部依赖、原生表单 + fetch；a11y 正确（<label> 包裹、role=status/alert、提交中禁用）；
// 优雅降级（网络异常 → 提示改用邮箱，绝不静默失败）。
import { useState } from "react";
import { DSR_TYPES, dsrText } from "../lib/privacyRequest.js";

const FIELD =
  "mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-200";

export default function DataSubjectRequestForm({ lang = "zh", endpoint = "/api/privacy-request" }) {
  const t = dsrText(lang);
  const [status, setStatus] = useState("idle"); // idle | submitting | ok | err
  const [form, setForm] = useState({ type: "access", email: "", message: "" });

  function onChange(e) {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (status === "submitting") return;
    setStatus("submitting");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(form),
      });
      setStatus(r.ok ? "ok" : "err");
    } catch (_e) {
      setStatus("err");
    }
  }

  const disabled = status === "submitting";

  return (
    <form
      onSubmit={onSubmit}
      className="space-y-4 bg-slate-50 rounded-xl p-5 border border-slate-100"
      aria-label={t.title}
    >
      <label className="block">
        <span className="text-sm font-medium text-slate-700">{t.typeLabel}</span>
        <select
          name="type"
          value={form.type}
          onChange={onChange}
          disabled={disabled}
          className={FIELD}
        >
          {DSR_TYPES.map((ty) => (
            <option key={ty} value={ty}>
              {t.types[ty]}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-sm font-medium text-slate-700">{t.emailLabel}</span>
        <input
          type="email"
          name="email"
          required
          autoComplete="email"
          value={form.email}
          onChange={onChange}
          disabled={disabled}
          placeholder={t.emailPlaceholder}
          className={FIELD}
        />
      </label>

      <label className="block">
        <span className="text-sm font-medium text-slate-700">{t.messageLabel}</span>
        <textarea
          name="message"
          value={form.message}
          onChange={onChange}
          disabled={disabled}
          rows={3}
          placeholder={t.messagePlaceholder}
          className={FIELD}
        />
      </label>

      <button
        type="submit"
        disabled={disabled}
        className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 disabled:opacity-50"
      >
        {disabled ? t.submitting : t.submit}
      </button>

      {status === "ok" && (
        <p role="status" className="text-sm text-emerald-600">
          {t.success}
        </p>
      )}
      {status === "err" && (
        <p role="alert" className="text-sm text-red-600">
          {t.error}
        </p>
      )}
    </form>
  );
}
