// 组件基件库(Step 3.1):Button/Card/Table/Badge/Dialog/Input/Tabs/Toast/空态/骨架屏/EChart。
// 全部自实现,零第三方 UI 依赖;设计 token 见 styles.css 的 @theme。
// echarts 不在此处同步引入:见 echart.tsx(按需注册 + 异步 chunk)。
import React, { Suspense, lazy, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Sun, Moon, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, CircleCheck, Info as InfoIcon } from 'lucide-react';

/** 图表配置项(宽松类型:页面侧都是字面量对象,无需耦合 echarts 类型)。 */
export type ChartOption = Record<string, unknown>;

// ── 鉴枢主题：明亮 / 暗黑模式切换，持久化 localStorage ──────────
export type Theme = 'light' | 'dark';
export function getTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  return t === 'dark' ? 'dark' : 'light';
}
export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('ccp-theme', t); } catch { /* 私密模式等 */ }
}
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setT] = useState<Theme>(getTheme());
  useEffect(() => {
    const obs = new MutationObserver(() => setT(getTheme()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  return [theme, setTheme];
}

/** 读取当前主题下某个 CSS 颜色变量(图表内联色跟随主题用)。 */
export function themeColor(name: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || '#888';
}

/** 主题切换按钮(顶栏用)：在鉴枢的明亮 / 暗黑模式间切换。 */
export function ThemeToggle() {
  const [theme, setT] = useTheme();
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? '切换到暗黑模式' : '切换到明亮模式';
  return (
    <button
      onClick={() => setT(next)}
      title={label}
      aria-label={label}
      className="flex h-7 w-7 items-center justify-center rounded-md border border-line bg-panel text-txt2 transition-all duration-150 hover:border-line2 hover:text-txt active:scale-90">
      {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
    </button>
  );
}

// ── Button ────────────────────────────────────────────────
type BtnVariant = 'primary' | 'default' | 'danger' | 'ghost';
export function Button({
  variant = 'default', size = 'md', loading, className = '', children, ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md'; loading?: boolean }) {
  const base = 'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed select-none active:scale-[0.97] active:brightness-95';
  const sizes = { sm: 'h-7 px-2.5 text-xs', md: 'h-9 px-3.5 text-sm' };
  const variants: Record<BtnVariant, string> = {
    primary: 'brand-gradient text-white hover:brightness-110 font-semibold shadow-sm',
    default: 'bg-panel text-txt border border-line hover:border-line2 hover:bg-panel2',
    danger: 'bg-err/10 text-err border border-err/30 hover:bg-err/20',
    ghost: 'text-txt2 hover:text-txt hover:bg-panel2',
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} disabled={loading || rest.disabled} {...rest}>
      {loading && <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

// ── Card ───────────────────────────────────────────────────
export function Card({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return <div className={`card-shadow rounded-xl border border-line bg-panel ${className}`}>{children}</div>;
}
export function CardHeader({ title, extra, icon }: { title: React.ReactNode; extra?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between border-b border-line px-4 py-3">
      <div className="flex items-center gap-2 text-sm font-semibold text-txt">
        {icon && <span className="text-accent">{icon}</span>}
        {title}
      </div>
      {extra}
    </div>
  );
}
export function CardBody({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return <div className={`p-4 ${className}`}>{children}</div>;
}

// ── 统计卡(H 视觉升级:六色系渐变 icon、大数字、hover 浮起)──
const STAT_TONES: Record<string, { grad: string; num: string }> = {
  // 同色系深浅渐变(单色 500→600):统一克制,避免跨色打架
  brand:  { grad: 'from-teal-500 to-teal-600',      num: 'text-txt' },
  sky:    { grad: 'from-sky-500 to-sky-600',         num: 'text-txt' },
  violet: { grad: 'from-violet-500 to-violet-600',   num: 'text-txt' },
  rose:   { grad: 'from-rose-400 to-rose-500',       num: 'text-rose' },
  amber:  { grad: 'from-amber-400 to-amber-500',     num: 'text-warn' },
  ok:     { grad: 'from-emerald-500 to-emerald-600', num: 'text-ok' },
};
export function StatCard({ label, value, unit, icon, tone = 'brand', status, sub }: {
  label: string; value: React.ReactNode; unit?: string; icon?: React.ReactNode;
  tone?: 'brand' | 'sky' | 'violet' | 'rose' | 'amber' | 'ok';
  status?: 'ok' | 'warn' | 'err';
  sub?: React.ReactNode; // 数值下方的补充说明行(两个页面共用的扩展)
}) {
  const t = STAT_TONES[tone] ?? STAT_TONES.brand;
  const statusColor = status === 'warn' ? 'text-warn' : status === 'err' ? 'text-err' : status === 'ok' ? 'text-ok' : '';
  return (
    <Card className="group flex items-center gap-4 px-4 py-4 transition-transform duration-200 hover:-translate-y-0.5">
      {icon && (
        <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${t.grad} text-white shadow-sm`}>
          {icon}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-xs text-txt2">{label}</span>
          {unit && <span className="shrink-0 text-[10px] text-txt3">{unit}</span>}
        </div>
        <div className={`tnum truncate text-[22px] font-bold leading-7 tracking-tight ${statusColor || t.num}`}>
          {value}
        </div>
        {sub && <div className="tnum mt-0.5 truncate text-[11px] text-txt3">{sub}</div>}
      </div>
    </Card>
  );
}

// ── Badge ──────────────────────────────────────────────────
export function Badge({ kind = 'default', children }: { kind?: 'default' | 'ok' | 'warn' | 'err' | 'accent'; children: React.ReactNode }) {
  const kinds = {
    default: 'anx-badge--neutral',
    ok: 'anx-badge--ok',
    warn: 'anx-badge--warn',
    err: 'anx-badge--danger',
    accent: 'anx-badge--brand',
  };
  return <span className={`anx-badge ${kinds[kind]}`}>{children}</span>;
}

// ── Table ─────────────────────────────────────────────────
export function Table({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full border-collapse text-left text-sm">{children}</table>
    </div>
  );
}
export function Th({ className = '', children }: { className?: string; children?: React.ReactNode }) {
  return <th className={`whitespace-nowrap border-b border-line px-3 py-2.5 text-xs font-medium text-txt2 ${className}`}>{children}</th>;
}
export function Td({ className = '', children }: { className?: string; children?: React.ReactNode }) {
  return <td className={`border-b border-line/50 px-3 py-2.5 align-middle ${className}`}>{children}</td>;
}

// ── Pagination(日志/总览最近请求共用;服务端或前端切片分页) ──
// 页码窗口:总页数 ≤7 全显;否则始终含首尾页,当前页±1,余下用省略号折叠。
function pageWindow(current: number, totalPages: number): (number | '…l' | '…r')[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
  const out: (number | '…l' | '…r')[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(totalPages - 1, current + 1);
  if (start > 2) out.push('…l');
  for (let p = start; p <= end; p++) out.push(p);
  if (end < totalPages - 1) out.push('…r');
  out.push(totalPages);
  return out;
}
export function Pagination({ page, total, pageSize, onChange, unit = '条' }: {
  page: number; total: number; pageSize: number; onChange: (p: number) => void; unit?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;
  const nums = pageWindow(page, totalPages);
  return (
    <div className="anx-pager">
      <span className="anx-pager__total">共 {fmtInt(total)} {unit} · 第 {page} / {totalPages} 页</span>
      <div className="anx-pager__nav">
        <button type="button" className="anx-pager__btn" aria-label="上一页" disabled={page <= 1}
          onClick={() => onChange(page - 1)}><ChevronLeft size={15} /></button>
        {nums.map(n => n === '…l' || n === '…r'
          ? <span key={n} className="anx-pager__gap">…</span>
          : <button key={n} type="button" aria-current={n === page ? 'page' : undefined}
              className={`anx-pager__btn anx-pager__btn--num${n === page ? ' is-current' : ''}`}
              onClick={() => onChange(n)}>{n}</button>)}
        <button type="button" className="anx-pager__btn" aria-label="下一页" disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}><ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

// ── Input / Select ────────────────────────────────────────
export const inputCls = 'h-9 w-full rounded-md border border-line bg-bg px-3 text-sm text-txt placeholder:text-txt3 focus:border-accent/60 outline-none transition-colors';
export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ''}`} />;
}

export type SelectOption = { value: string; label: React.ReactNode };

/** 鉴枢 SelectMenu：自绘 listbox（Teleport 到 body + fixed 定位），替代原生 select。 */
export function SelectMenu({ value, onChange, options, placeholder = '', disabled = false, className = '', ariaLabel }: {
  value: string; onChange: (value: string) => void; options: SelectOption[];
  placeholder?: string; disabled?: boolean; className?: string; ariaLabel?: string;
}) {
  const ctrlId = useId();
  const listId = `${ctrlId}_list`;
  const [open, setOpen] = useState(false);
  const [placed, setPlaced] = useState(false);
  const [up, setUp] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState({ left: 0, top: 0, w: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const selectedIndex = options.findIndex(o => o.value === value);
  const selectedLabel = selectedIndex >= 0 ? options[selectedIndex].label : '';
  const optId = (i: number) => `${ctrlId}_opt_${i}`;

  const place = () => {
    const btn = btnRef.current, panel = panelRef.current;
    if (!btn || !panel) return;
    const r = btn.getBoundingClientRect();
    panel.style.minWidth = Math.round(r.width) + 'px';
    const pw = panel.offsetWidth, ph = panel.offsetHeight;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - pw - 8));
    let top = r.bottom + 6, upwards = false;
    if (top + ph > window.innerHeight - 8 && r.top - 6 - ph >= 8) { top = r.top - 6 - ph; upwards = true; }
    else if (top + ph > window.innerHeight - 8) top = Math.max(8, window.innerHeight - ph - 8);
    setPos({ left: Math.round(left), top: Math.round(top), w: Math.round(r.width) });
    setUp(upwards);
  };

  const ensureVisible = () => {
    const panel = panelRef.current;
    if (!panel) return;
    const el = panel.querySelector<HTMLElement>('.anx-fsel__opt.is-active');
    if (!el) return;
    const top = el.offsetTop, bottom = top + el.offsetHeight;
    if (top < panel.scrollTop) panel.scrollTop = Math.max(0, top - 6);
    else if (bottom > panel.scrollTop + panel.clientHeight) panel.scrollTop = bottom - panel.clientHeight + 6;
  };

  const openPanel = () => {
    if (disabled || !options.length) return;
    setActive(Math.max(0, selectedIndex));
    setPlaced(false);
    setOpen(true);
  };
  const close = (backToButton = false) => {
    if (!open) return;
    setOpen(false);
    setPlaced(false);
    if (backToButton) btnRef.current?.focus();
  };
  const choose = (o: SelectOption) => {
    if (o.value !== value) onChange(o.value);
    close();
    btnRef.current?.focus();
  };
  const move = (delta: number) => {
    const n = options.length;
    if (!n) return;
    setActive(a => (a + delta + n) % n);
  };

  const onButtonKeydown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault(); openPanel();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); move(1); break;
      case 'ArrowUp': e.preventDefault(); move(-1); break;
      case 'Home': e.preventDefault(); setActive(0); break;
      case 'End': e.preventDefault(); setActive(options.length - 1); break;
      case 'Enter':
      case ' ': e.preventDefault(); if (options[active]) choose(options[active]); break;
      case 'Escape': e.preventDefault(); close(true); break;
      case 'Tab': close(); break;
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    setPlaced(true);
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onDocPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      close();
    };
    const onDocKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(true); };
    const onWinScroll = () => place();
    const onWinResize = () => place();
    document.addEventListener('pointerdown', onDocPointer, true);
    document.addEventListener('keydown', onDocKey);
    window.addEventListener('scroll', onWinScroll, true);
    window.addEventListener('resize', onWinResize);
    return () => {
      document.removeEventListener('pointerdown', onDocPointer, true);
      document.removeEventListener('keydown', onDocKey);
      window.removeEventListener('scroll', onWinScroll, true);
      window.removeEventListener('resize', onWinResize);
    };
  }, [open]);

  useEffect(() => { if (open && placed) ensureVisible(); }, [open, placed, active]);
  useEffect(() => { if (active >= options.length) setActive(Math.max(0, options.length - 1)); }, [options.length, active]);

  return (
    <div className={`anx-fsel ${className}`}>
      <button ref={btnRef} id={ctrlId} type="button" className="anx-fsel__btn" role="combobox"
        aria-haspopup="listbox" aria-expanded={open ? 'true' : 'false'} aria-controls={listId}
        aria-activedescendant={open ? optId(active) : undefined} aria-label={ariaLabel}
        disabled={disabled} onClick={() => (open ? close() : openPanel())} onKeyDown={onButtonKeydown}>
        {selectedLabel ? <span className="anx-fsel__value">{selectedLabel}</span>
          : <span className="anx-fsel__value anx-fsel__value--empty">{placeholder}</span>}
        <ChevronDown size={16} strokeWidth={1.8} className="anx-fsel__caret" />
      </button>
      {open && createPortal(
        <div ref={panelRef} className="anx-fsel__panel" id={listId} role="listbox"
          data-up={up ? 'true' : 'false'}
          style={{ left: pos.left, top: pos.top, minWidth: pos.w, transformOrigin: (up ? 'bottom' : 'top') + ' center', visibility: placed ? 'visible' : 'hidden' }}>
          {options.map((o, i) => (
            <div key={o.value} id={optId(i)} role="option" aria-selected={o.value === value ? 'true' : 'false'}
              className={`anx-fsel__opt${i === active ? ' is-active' : ''}${o.value === value ? ' is-selected' : ''}`}
              title={typeof o.label === 'string' ? o.label : undefined}
              style={{ animationDelay: `${Math.min(i, 8) * 16}ms` }}
              onMouseEnter={() => setActive(i)} onMouseDown={e => e.preventDefault()} onClick={() => choose(o)}>
              <span className="anx-fsel__optlabel">{o.label}</span>
              <span className="anx-fsel__check" aria-hidden="true"><Check size={14} strokeWidth={2.1} /></span>
            </div>
          ))}
        </div>, document.body)}
    </div>
  );
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-xs font-medium text-txt2">{label}</div>
      {children}
      {hint && <div className="mt-1 text-xs text-txt3">{hint}</div>}
    </label>
  );
}

// ── Tabs ───────────────────────────────────────────────────
export function Tabs({ items, value, onChange }: { items: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ x: 0, w: 0 });
  const [ready, setReady] = useState(false);

  const measure = (): boolean => {
    const box = rootRef.current;
    const active = box?.querySelector<HTMLElement>('.anx-segmented__opt[aria-pressed="true"]');
    if (!box || !active) return false;
    const b = box.getBoundingClientRect(), r = active.getBoundingClientRect();
    if (!r.width) return false;
    const x = r.left - b.left, w = r.width;
    setThumb(prev => (prev.x === x && prev.w === w ? prev : { x, w }));
    return true;
  };

  useEffect(() => {
    let raf = 0, attempts = 0;
    const tick = () => {
      if (measure()) { raf = requestAnimationFrame(() => setReady(true)); return; }
      if (attempts++ < 60) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => { const raf = requestAnimationFrame(measure); return () => cancelAnimationFrame(raf); }, [value]);
  useEffect(() => {
    const box = rootRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={rootRef} className={`anx-segmented${ready ? ' is-ready' : ''}`} role="group">
      <span className="anx-segmented__thumb" style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }} aria-hidden="true" />
      {items.map(it => (
        <button key={it.id} type="button" className="anx-segmented__opt" aria-pressed={value === it.id}
          onClick={() => onChange(it.id)}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

// ── Dialog ─────────────────────────────────────────────────
export function Dialog({ open, title, onClose, children, footer, width = 'max-w-md' }: {
  open: boolean; title: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 anim-pop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`card-shadow anim-pop w-full ${width} rounded-xl border border-line bg-panel`}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="text-sm font-semibold text-txt">{title}</div>
          <button onClick={onClose} className="rounded p-1 text-txt3 transition-all duration-150 hover:bg-panel2 hover:text-txt active:scale-90"><X size={16} /></button>
        </div>
        <div className="px-4 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

// ── Toast（鉴枢通知样式）────────────────────────────────────
type ToastTone = 'ok' | 'danger' | 'info';
type ToastItem = { id: number; tone: ToastTone; title: string; text?: string; closing: boolean };
let toastSeq = 0;
const toastListeners = new Set<(items: ToastItem[]) => void>();
let toastItems: ToastItem[] = [];
function emitToasts() { toastListeners.forEach(f => f([...toastItems])); }
export function dismissToast(id: number) {
  const item = toastItems.find(t => t.id === id);
  if (!item || item.closing) return;
  toastItems = toastItems.map(t => t.id === id ? { ...t, closing: true } : t);
  emitToasts();
  setTimeout(() => { toastItems = toastItems.filter(t => t.id !== id); emitToasts(); }, 170);
}
export function toast(kind: 'ok' | 'err' | 'info', text: string): () => void {
  const item: ToastItem = { id: ++toastSeq, tone: kind === 'err' ? 'danger' : kind, title: text, closing: false };
  toastItems = [...toastItems, item];
  emitToasts();
  setTimeout(() => dismissToast(item.id), 4600);
  return () => dismissToast(item.id);
}
export function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    toastListeners.add(setItems);
    setItems([...toastItems]);
    return () => { toastListeners.delete(setItems); };
  }, []);
  const layer = document.getElementById('toast-layer');
  if (!layer) return null;
  return createPortal(
    <>
      {items.map(t => (
        <div key={t.id} className={`anx-toast anx-toast--${t.tone}${t.closing ? ' is-closing' : ''}`}
          role={t.tone === 'danger' ? 'alert' : 'status'}>
          <span className="anx-toast__icon">{t.tone === 'ok' ? <CircleCheck size={17} /> : t.tone === 'danger' ? <CircleAlert size={17} /> : <InfoIcon size={17} />}</span>
          <div className="anx-toast__body">
            <p className="anx-toast__title">{t.title}</p>
            {t.text && <p className="anx-toast__text">{t.text}</p>}
          </div>
          <button type="button" className="anx-toast__close" aria-label="关闭通知" onClick={() => dismissToast(t.id)}><X size={14} /></button>
        </div>
      ))}
    </>,
    layer,
  );
}

// ── 空态 / 骨架屏 / 居中加载 ───────────────────────────────
export function EmptyState({ icon, title, hint }: { icon?: React.ReactNode; title: string; hint?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
      <div className="text-txt3">{icon ?? '·'}</div>
      <div className="text-sm font-medium text-txt2">{title}</div>
      {hint && <div className="max-w-sm text-xs text-txt3">{hint}</div>}
    </div>
  );
}
export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}
export function Loading({ children = '加载中…' }: { children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-center gap-2 px-6 py-16 text-sm text-txt3">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-line2 border-t-accent" />
      {children}
    </div>
  );
}

// ── EChart 封装(自动 resize + dispose;echarts 本体异步加载) ──
const EChartReal = lazy(() => import('./echart'));
export function EChart({ option, className = 'h-64' }: { option: ChartOption; className?: string }) {
  // chunk 加载期间用与图表同尺寸的骨架占位,避免布局跳动
  return (
    <Suspense fallback={<div className={`skeleton ${className}`} />}>
      <EChartReal option={option} className={className} />
    </Suspense>
  );
}

/** 柱状图垂直渐变填充(上亮下沉,大气感)。纯对象字面量,echarts 直接识别。 */
export function vgrad(top: string, bottom: string) {
  return {
    type: 'linear' as const, x: 0, y: 0, x2: 0, y2: 1,
    colorStops: [
      { offset: 0, color: top },
      { offset: 1, color: bottom },
    ],
  };
}

// ECharts 基础配置:随当前主题生成(颜色取设计 token,图表与界面一致)
export function echartsBase() {
  const dark = getTheme() === 'dark';
  return {
    backgroundColor: 'transparent',
    textStyle: { color: themeColor('--color-txt2'), fontFamily: themeColor('--font-mono') },
    grid: { top: 36, right: 16, bottom: 28, left: 52 },
    tooltip: {
      backgroundColor: themeColor('--color-panel'),
      borderColor: themeColor('--color-line2'),
      textStyle: { color: themeColor('--color-txt'), fontSize: 12 },
      trigger: 'axis' as const,
      extraCssText: dark ? '' : 'box-shadow: 0 4px 16px rgba(23,32,48,0.12);',
    },
  };
}

// ── 工具函数 ───────────────────────────────────────────────
export function fmtInt(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString('zh-Hans-CN');
}
export function fmtK(n: number | null | undefined): string {
  const v = n ?? 0;
  if (v >= 1_000_000) return (v / 1_000_000).toFixed(1) + 'M';
  if (v >= 1000) return (v / 1000).toFixed(1) + 'K';
  return String(v);
}
export function fmtMs(n: number | null | undefined): string {
  const v = n ?? 0;
  return v >= 1000 ? (v / 1000).toFixed(1) + 's' : v + 'ms';
}
export function fmtTime(ts: number | null | undefined): string {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('zh-Hans-CN', { hour12: false });
}
export function fmtAgo(ts: number | null | undefined): string {
  if (!ts) return '从未';
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s} 秒前`;
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  return `${Math.floor(s / 86400)} 天前`;
}

// 剪贴板写入:优先 Clipboard API,非安全上下文(HTTP/局域网 IP 访问)降级 execCommand
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
