// ⚡ 电小樱 · EDA 代码模板构建器
// 模板 = 自包含异步函数源码 (eda, a) => {...}。不能引用模块级变量（源码会被序列化发到 EDA 内执行）。
// 共享的辅助代码通过 prelude（字符串）拼接到函数体开头。
import { PRELUDE } from './prelude.js';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

export function make(name, body, prelude = PRELUDE) {
  if (!/\breturn\b/.test(body)) throw new Error(`模板 ${name} 没有 return 语句`);
  let fn;
  try { fn = new AsyncFunction('eda', 'a', `${prelude}\n${body}`); } catch (e) { throw new Error(`模板 ${name} 语法错误: ${e.message}`); }
  Object.defineProperty(fn, 'name', { value: name });
  fn.templateName = name;
  return fn;
}

/** 列出模块导出的全部模板（用于自检） */
export function templatesOf(mod) { return Object.entries(mod).filter(([k, v]) => typeof v === 'function' && v.templateName).map(([k, v]) => [k, v]); }
