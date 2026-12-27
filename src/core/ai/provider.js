// ⚡ 电小樱 · AI 提供商抽象（OpenAI 兼容协议：智谱 GLM / DeepSeek / Moonshot / Qwen / OpenAI / Ollama / LM Studio / 自定义）
// 零依赖：使用 Node 20+ 内置 fetch。
import { resolveAi } from '../../config.js';

export class AiError extends Error { constructor(message, code = 'AI_ERROR', extra = {}) { super(message); this.code = code; Object.assign(this, extra); } }

export class AiProvider {
  constructor(opts = {}) {
    this.baseUrl = String(opts.baseUrl || '').replace(/\/$/, '');
    this.apiKey = opts.apiKey || 'local';
    this.model = opts.model;
    this.visionModel = opts.visionModel || opts.model;
    this.temperature = opts.temperature ?? 0.3;
    this.maxTokens = opts.maxTokens ?? 4096;
    this.timeoutMs = opts.timeoutMs ?? 120000;
    this.provider = opts.provider || 'custom';
    this.stats = { calls: 0, tokensIn: 0, tokensOut: 0, errors: 0 };
  }
  static fromConfig(cfg) { const r = resolveAi(cfg); if (!r.ok) throw new AiError(r.reason, 'AI_NOT_CONFIGURED'); return new AiProvider(r); }
  get configured() { return !!this.baseUrl && !!this.model; }

  async #post(path, body, timeoutMs) {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs || this.timeoutMs);
    try {
      const res = await fetch(this.baseUrl + path, { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` }, body: JSON.stringify(body) });
      const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* ignore */ }
      if (!res.ok) { const msg = json?.error?.message || json?.message || text.slice(0, 300) || `HTTP ${res.status}`; throw new AiError(`AI 接口错误 (${res.status}): ${msg}`, 'AI_HTTP_ERROR', { status: res.status }); }
      if (!json) throw new AiError('AI 接口返回非 JSON', 'AI_BAD_RESPONSE');
      return json;
    } catch (e) { if (e.name === 'AbortError') throw new AiError(`AI 请求超时（${timeoutMs || this.timeoutMs}ms）`, 'AI_TIMEOUT'); throw e; } finally { clearTimeout(t); }
  }

  /** 非流式对话 */
  async chat({ system, messages = [], json = false, tools = null, maxTokens, temperature, model, images = null, timeoutMs } = {}) {
    if (!this.configured) throw new AiError('AI 未配置 baseUrl/model', 'AI_NOT_CONFIGURED');
    const msgs = [];
    if (system) msgs.push({ role: 'system', content: system });
    for (const m of messages) msgs.push(typeof m === 'string' ? { role: 'user', content: m } : m);
    if (images?.length && msgs.length) {
      const last = msgs[msgs.length - 1]; const parts = images.map((b64) => ({ type: 'image_url', image_url: { url: b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}` } }));
      last.content = [{ type: 'text', text: typeof last.content === 'string' ? last.content : JSON.stringify(last.content) }, ...parts];
    }
    const body = { model: model || (images?.length ? this.visionModel : this.model), messages: msgs, temperature: temperature ?? this.temperature, max_tokens: maxTokens ?? this.maxTokens };
    if (json && this.#supportsJsonMode) body.response_format = { type: 'json_object' };
    if (tools?.length) { body.tools = tools; body.tool_choice = 'auto'; }
    this.stats.calls++;
    try {
      const out = await this.#post('/chat/completions', body, timeoutMs);
      const choice = out.choices?.[0] || {};
      const msg = choice.message || {};
      const usage = out.usage || {};
      this.stats.tokensIn += usage.prompt_tokens || 0; this.stats.tokensOut += usage.completion_tokens || 0;
      const text = msg.content ? (Array.isArray(msg.content) ? msg.content.map((c) => c.text || '').join('') : String(msg.content)) : '';
      return { ok: true, text, json: json ? extractJson(text) : null, toolCalls: msg.tool_calls || null, finishReason: choice.finish_reason, usage, model: out.model || body.model };
    } catch (e) { this.stats.errors++; throw e; }
  }
  get #supportsJsonMode() { return !/ollama|lmstudio/i.test(this.provider) && !/11434|1234/.test(this.baseUrl); }

  /** 流式对话（SSE），async 迭代产出 {delta, done, usage} */
  async *stream({ system, messages = [], maxTokens, temperature, model, timeoutMs = 300000 }) {
    if (!this.configured) throw new AiError('AI 未配置 baseUrl/model', 'AI_NOT_CONFIGURED');
    const msgs = [...(system ? [{ role: 'system', content: system }] : []), ...messages.map((m) => (typeof m === 'string' ? { role: 'user', content: m } : m))];
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(this.baseUrl + '/chat/completions', { method: 'POST', signal: ctrl.signal, headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` }, body: JSON.stringify({ model: model || this.model, messages: msgs, temperature: temperature ?? this.temperature, max_tokens: maxTokens ?? this.maxTokens, stream: true }) });
      if (!res.ok) { const text = await res.text(); throw new AiError(`AI 接口错误 (${res.status}): ${text.slice(0, 200)}`, 'AI_HTTP_ERROR', { status: res.status }); }
      const decoder = new TextDecoder(); let buf = ''; let usage = null;
      for await (const chunk of res.body) {
        buf += decoder.decode(chunk, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim(); if (data === '[DONE]') { yield { done: true, usage }; return; }
          try { const j = JSON.parse(data); const d = j.choices?.[0]?.delta?.content; if (j.usage) usage = j.usage; if (d) yield { delta: d, usage }; } catch { /* skip */ }
        }
      }
      yield { done: true, usage };
    } catch (e) { if (e.name === 'AbortError') throw new AiError('AI 流式请求超时', 'AI_TIMEOUT'); throw e; } finally { clearTimeout(t); }
  }

  /** 列出可用模型（用于 AI 配置向导） */
  async listModels() {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 15000);
    try { const res = await fetch(this.baseUrl + '/models', { signal: ctrl.signal, headers: { authorization: `Bearer ${this.apiKey}` } }); const j = await res.json(); return (j.data || j.models || []).map((m) => m.id || m.name || m).filter((x) => typeof x === 'string'); }
    finally { clearTimeout(t); }
  }

  /** 连通性测试 */
  async ping() { const t0 = Date.now(); try { const r = await this.chat({ messages: ['回复“OK”两个字母'], maxTokens: 8, temperature: 0 }); return { ok: true, model: r.model, ms: Date.now() - t0, reply: r.text.slice(0, 40) }; } catch (e) { return { ok: false, error: e.message, ms: Date.now() - t0 }; } }
}

/** 从模型输出里稳健地抠 JSON（支持 ```json 围栏、前后废话） */
export function extractJson(text) {
  if (text === null || text === undefined) return null;
  let s = String(text).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i); if (fence) s = fence[1].trim();
  try { return JSON.parse(s); } catch { /* continue */ }
  for (const open of ['{', '[']) {
    const close = open === '{' ? '}' : ']'; const start = s.indexOf(open); if (start < 0) continue;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) { const ch = s[i]; if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; } if (ch === '"') inStr = true; else if (ch === open) depth++; else if (ch === close) { depth--; if (depth === 0) { try { return JSON.parse(s.slice(start, i + 1)); } catch { break; } } } }
  }
  return null;
}

/** 把 JSON 对象压缩成模型易读的紧凑文本（控制上下文长度） */
export function compact(obj, maxChars = 12000) {
  let s = JSON.stringify(obj);
  if (s.length <= maxChars) return s;
  // 优先裁剪数组
  const shrink = (v, depth = 0) => { if (Array.isArray(v)) { const n = Math.max(3, Math.floor(v.length / 2)); return v.slice(0, n).map((x) => shrink(x, depth + 1)).concat(v.length > n ? [{ _truncated: `${v.length - n} more` }] : []); } if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = depth > 2 && typeof x === 'object' ? (Array.isArray(x) ? `[${x.length}]` : '{…}') : shrink(x, depth + 1); return o; } return v; };
  for (let i = 0; i < 4 && s.length > maxChars; i++) { obj = shrink(obj); s = JSON.stringify(obj); }
  return s.slice(0, maxChars * 1.2);
}
