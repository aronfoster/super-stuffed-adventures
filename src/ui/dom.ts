import { isLow } from './view-model.ts'

type Child = Node | string | number | false | null | undefined
type Props = Record<string, unknown>

/** Small element builder. Text is always inserted as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props = {}, ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (name.startsWith('on') && typeof value === 'function') {
      element.addEventListener(name.slice(2), value as EventListener)
    } else if (name === 'style') {
      for (const [property, setting] of Object.entries(value as Record<string, string>)) {
        element.style.setProperty(property, setting)
      }
    } else {
      element.setAttribute(name, value === true ? '' : String(value))
    }
  }
  for (const child of children) {
    if (child !== false && child !== null && child !== undefined) element.append(typeof child === 'number' ? String(child) : child)
  }
  return element
}

export function button(label: Child | Child[], onclick: () => void, props: Props = {}): HTMLButtonElement {
  return h('button', { type: 'button', onclick, ...props }, ...(Array.isArray(label) ? label : [label]))
}

/** Pixel meter with its value in text, so it never relies on color alone. */
export function meter(label: string, value: number, max: number, kind: 'hp' | 'mp' | 'xp'): HTMLElement {
  const element = h('div', { class: `meter meter-${kind}` },
    h('span', { class: 'meter-label' }, label),
    h('span', { class: 'meter-track', 'aria-hidden': 'true' }, h('span', { class: 'meter-fill' })),
    h('span', { class: 'meter-value' }))
  setMeter(element, value, max)
  return element
}

export function setMeter(element: HTMLElement, value: number, max: number): void {
  const fill = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  element.style.setProperty('--fill', String(fill))
  element.classList.toggle('is-low', !element.classList.contains('meter-xp') && isLow(value, max))
  element.querySelector('.meter-value')!.textContent = `${value}/${max}`
}

/** Pixel art image. The nearby text already names it, so it stays silent for screen readers. */
export function picture(src: string, className: string): HTMLImageElement {
  return h('img', { src, class: className, alt: '', draggable: 'false' })
}

export const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
