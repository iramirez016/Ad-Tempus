/**
 * Lightweight no-HMR replacement for Vite's `/@vite/client` module.
 *
 * When Vite runs in `middlewareMode` with `hmr: false` and `ws: false`,
 * Vite still injects `<script type="module" src="/@vite/client">` and transforms
 * CSS modules to import `updateStyle`, `removeStyle`, and `createHotContext`
 * from `/@vite/client`. Vite's built-in client script unconditionally opens a
 * WebSocket to port 24678 and throws an unhandled rejection (`WebSocket closed
 * without opened.`) behind reverse proxies where HMR WebSockets are disabled.
 *
 * Serving this shim for `/@vite/client` keeps CSS injection and module helpers
 * working without attempting any WebSocket connection.
 */
export const NO_HMR_VITE_CLIENT_SCRIPT = `const sheetsMap = new Map();

if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    const id = el.getAttribute('data-vite-dev-id');
    if (id) sheetsMap.set(id, el);
  });
}

export function updateStyle(id, content) {
  if (typeof document === 'undefined') return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  if (typeof document === 'undefined') return;
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
  }
  sheetsMap.delete(id);
}

const noop = () => {};

export function createHotContext() {
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}

const BaseElement = typeof HTMLElement !== 'undefined' ? HTMLElement : class {};

export class ErrorOverlay extends BaseElement {
  close() {
    this.remove?.();
  }
}
`
