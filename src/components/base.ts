// 原生 Web Components 基类：Shadow DOM + 模板渲染 + store 订阅
import { store } from '../state/store';

export abstract class BaseComponent extends HTMLElement {
  protected root: ShadowRoot;
  private unsubscribe?: () => void;

  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
  }

  connectedCallback(): void {
    this.root.innerHTML = this.template();
    this.bind();
    this.render();
    this.unsubscribe = store.subscribe(() => this.render());
  }

  disconnectedCallback(): void {
    this.unsubscribe?.();
  }

  /** 静态骨架（只渲染一次） */
  protected abstract template(): string;
  /** 状态变更时更新（默认全量刷新文本，组件可覆写为增量更新） */
  protected abstract render(): void;
  /** 事件绑定（只执行一次，绑定到 shadowRoot 用事件委托） */
  protected bind(): void {}

  protected $(sel: string): HTMLElement {
    return this.root.querySelector(sel) as HTMLElement;
  }

  protected $all(sel: string): HTMLElement[] {
    return [...this.root.querySelectorAll(sel)] as HTMLElement[];
  }

  protected emit(name: string, detail?: unknown): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
}

/** 数字格式化 */
export function fmtDur(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

export function pct(x: number, digits = 1): string {
  return `${(x * 100).toFixed(digits)}%`;
}
