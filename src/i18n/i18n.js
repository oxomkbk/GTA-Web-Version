import en from './locales/en-US.js';
import zh from './locales/zh-CN.js';

// ----------------------------------------------------------------------------
// LocalizationManager: one source of truth for every string in the game.
// t('ns.key', { n: 3 }) looks the key up in the active locale (falling back to
// English), interpolates {vars}, and records missing keys for QA. Elements
// with data-i18n / data-i18n-attr are re-translated live on language change.
// ----------------------------------------------------------------------------

const LOCALES = { 'en-US': en, 'zh-CN': zh };
const KEY = 'solana-bay-lang';
const listeners = new Set();
export const missing = new Set();

function detect() {
  try { const s = localStorage.getItem(KEY); if (s && LOCALES[s]) return s; } catch { /* ignore */ }
  const nav = (navigator.languages || [navigator.language || 'en']).join(',').toLowerCase();
  return /\bzh/.test(nav) ? 'zh-CN' : 'en-US';
}

let lang = detect();

function lookup(dict, key) {
  let o = dict;
  for (const part of key.split('.')) { if (o == null) return undefined; o = o[part]; }
  return o;
}

export function t(key, vars) {
  let s = lookup(LOCALES[lang], key);
  if (s === undefined) { s = lookup(en, key); missing.add(`${lang}:${key}`); }
  if (s === undefined) { missing.add(`en-US:${key}`); return key; }
  if (typeof s === 'function') return s(vars || {});
  if (Array.isArray(s)) return s;
  if (vars) s = s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));
  return s;
}

// a random line from an array resource
export function tPick(key, rand = Math.random) {
  const arr = t(key);
  return Array.isArray(arr) ? arr[Math.floor(rand() * arr.length)] : arr;
}

export function getLang() { return lang; }
export function isZh() { return lang === 'zh-CN'; }

export function setLang(l) {
  if (!LOCALES[l] || l === lang) return;
  lang = l;
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  applyDom();
  for (const f of listeners) f(l);
}

export function onLangChange(f) { listeners.add(f); return () => listeners.delete(f); }

export function applyDom(root = document) {
  document.documentElement.lang = lang === 'zh-CN' ? 'zh-CN' : 'en';
  document.body?.classList.toggle('lang-zh', lang === 'zh-CN');
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(';')) { const [attr, k] = pair.split(':'); if (attr && k) el.setAttribute(attr, t(k)); }
  });
  root.querySelectorAll('.lang-switch button').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  document.title = t('meta.title');
}

const nf = { 'en-US': new Intl.NumberFormat('en-US'), 'zh-CN': new Intl.NumberFormat('zh-CN') };
export function fmtNum(n) { return nf[lang].format(Math.round(n)); }
export function fmtMoney(n) { return lang === 'zh-CN' ? `${fmtNum(n)} 湾币` : `$${fmtNum(n)}`; }
export function fmtClockHM(h24, m) {
  if (lang === 'zh-CN') { const p = h24 < 6 ? '凌晨' : h24 < 12 ? '上午' : h24 < 18 ? '下午' : '晚上'; return `${p} ${((h24 + 11) % 12) + 1}:${String(m).padStart(2, '0')}`; }
  return `${((h24 + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h24 >= 12 ? 'PM' : 'AM'}`;
}
export function fmtTime(sec) { const m = Math.floor(sec / 60), s = Math.floor(sec % 60); return `${m}:${String(s).padStart(2, '0')}`; }

// display name for a key code, localized where it matters
export function keyLabel(code) {
  if (!code) return '—';
  const special = { Space: t('keys.space'), ShiftLeft: t('keys.shift'), ShiftRight: t('keys.rshift'), ControlLeft: 'Ctrl', Tab: 'Tab', Escape: 'Esc', Enter: 'Enter', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Mouse0: t('keys.lmb'), Mouse2: t('keys.rmb'), AltLeft: 'Alt', CapsLock: 'Caps' };
  if (special[code]) return special[code];
  return code.replace(/^Key/, '').replace(/^Digit/, '');
}

// a language toggle "中文 | English" that can be dropped into any panel
export function langSwitchHTML() {
  return `<div class="lang-switch" role="group" aria-label="Language / 语言"><button type="button" data-lang="zh-CN" class="${lang === 'zh-CN' ? 'on' : ''}">中文</button><span>|</span><button type="button" data-lang="en-US" class="${lang === 'en-US' ? 'on' : ''}">English</button></div>`;
}
export function bindLangSwitches(root = document) {
  root.querySelectorAll('.lang-switch button').forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.addEventListener('click', (e) => { e.stopPropagation(); setLang(b.dataset.lang); });
  });
}
