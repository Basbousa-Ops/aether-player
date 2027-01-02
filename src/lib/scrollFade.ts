import { powerManager } from './powerManager';

const SCROLL_SELECTOR = '.aether-scroll, .aether-scroll-x';

function setAttrIfChanged(el: HTMLElement, name: string, value: string): void {
  if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

function clearFadeAttrs(el: HTMLElement): void {
  el.removeAttribute('data-fade-top');
  el.removeAttribute('data-fade-bottom');
  el.removeAttribute('data-fade-left');
  el.removeAttribute('data-fade-right');
}

function isEligibleScrollElement(node: unknown): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  if (!node.matches(SCROLL_SELECTOR)) return false;
  return node.getAttribute('data-no-scroll-fade') !== 'true';
}

function updateElementScrollFade(el: HTMLElement): void {
  if (powerManager.isSleeping()) return;
  if (el.getAttribute('data-no-scroll-fade') === 'true') {
    clearFadeAttrs(el);
    return;
  }

  const scrollTop = el.scrollTop;
  const scrollHeight = el.scrollHeight;
  const clientHeight = el.clientHeight;
  const scrollLeft = el.scrollLeft;
  const scrollWidth = el.scrollWidth;
  const clientWidth = el.clientWidth;

  const canScrollY = scrollHeight - clientHeight > 2;
  const fadeTop = canScrollY && scrollTop > 2 ? 'true' : 'false';
  const fadeBottom =
    canScrollY && scrollTop + clientHeight < scrollHeight - 2 ? 'true' : 'false';

  const canScrollX = scrollWidth - clientWidth > 2;
  let fadeLeft = 'false';
  let fadeRight = 'false';

  if (canScrollX) {
    const absLeft = Math.abs(scrollLeft);
    const isRtl =
      typeof getComputedStyle === 'function' &&
      getComputedStyle(el).direction === 'rtl';

    if (isRtl) {
      fadeRight = absLeft > 2 ? 'true' : 'false';
      fadeLeft = absLeft + clientWidth < scrollWidth - 2 ? 'true' : 'false';
    } else {
      fadeLeft = scrollLeft > 2 ? 'true' : 'false';
      fadeRight = scrollLeft + clientWidth < scrollWidth - 2 ? 'true' : 'false';
    }
  }

  setAttrIfChanged(el, 'data-fade-top', fadeTop);
  setAttrIfChanged(el, 'data-fade-bottom', fadeBottom);
  setAttrIfChanged(el, 'data-fade-left', fadeLeft);
  setAttrIfChanged(el, 'data-fade-right', fadeRight);
}

export function initGlobalScrollFade(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const tracked = new Set<HTMLElement>();
  const pendingUpdate = new Set<HTMLElement>();
  let rafId: number | null = null;

  const flushPending = () => {
    rafId = null;
    if (powerManager.isSleeping()) {
      pendingUpdate.clear();
      return;
    }
    const items = Array.from(pendingUpdate);
    pendingUpdate.clear();
    for (const el of items) {
      if (el.isConnected) {
        updateElementScrollFade(el);
      } else {
        untrack(el);
      }
    }
  };

  const scheduleUpdate = (el: HTMLElement) => {
    if (powerManager.isSleeping()) return;
    pendingUpdate.add(el);
    if (rafId === null) {
      rafId = window.requestAnimationFrame(flushPending);
    }
  };

  const ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver((entries) => {
          if (powerManager.isSleeping()) return;
          for (const entry of entries) {
            if (entry.target instanceof HTMLElement) {
              scheduleUpdate(entry.target);
            }
          }
        })
      : null;

  const track = (el: HTMLElement) => {
    if (el.getAttribute('data-no-scroll-fade') === 'true') {
      untrack(el);
      clearFadeAttrs(el);
      return;
    }
    if (!tracked.has(el)) {
      tracked.add(el);
      ro?.observe(el);
    }
    scheduleUpdate(el);
  };

  const untrack = (el: HTMLElement) => {
    if (tracked.has(el)) {
      tracked.delete(el);
      ro?.unobserve(el);
    }
    pendingUpdate.delete(el);
  };

  const scanSubtree = (root: ParentNode) => {
    if (root instanceof HTMLElement && isEligibleScrollElement(root)) {
      track(root);
    }
    const nodes = root.querySelectorAll<HTMLElement>(SCROLL_SELECTOR);
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i];
      if (isEligibleScrollElement(el)) {
        track(el);
      } else {
        untrack(el);
        clearFadeAttrs(el);
      }
    }
  };

  const untrackSubtree = (root: Node) => {
    if (!(root instanceof HTMLElement)) return;
    if (tracked.has(root)) {
      untrack(root);
    }
    const nodes = root.querySelectorAll<HTMLElement>(SCROLL_SELECTOR);
    for (let i = 0; i < nodes.length; i++) {
      untrack(nodes[i]);
    }
  };

  const onScroll = (event: Event) => {
    const target = event.target;
    if (!isEligibleScrollElement(target)) return;
    if (!tracked.has(target)) {
      tracked.add(target);
      ro?.observe(target);
    }
    updateElementScrollFade(target);
  };

  document.addEventListener('scroll', onScroll, {
    capture: true,
    passive: true,
  });

  const mo =
    typeof MutationObserver !== 'undefined' && document.body
      ? new MutationObserver((mutations) => {
          for (const m of mutations) {
            if (m.type === 'childList') {
              for (let i = 0; i < m.removedNodes.length; i++) {
                untrackSubtree(m.removedNodes[i]);
              }
              for (let i = 0; i < m.addedNodes.length; i++) {
                const node = m.addedNodes[i];
                if (node instanceof HTMLElement) {
                  scanSubtree(node);
                }
              }
              let anc: Element | null =
                m.target instanceof Element ? m.target : m.target.parentElement;
              while (anc) {
                if (anc instanceof HTMLElement && tracked.has(anc)) {
                  scheduleUpdate(anc);
                }
                anc = anc.parentElement;
              }
            } else if (m.type === 'attributes' && m.target instanceof HTMLElement) {
              if (isEligibleScrollElement(m.target)) {
                track(m.target);
              } else {
                untrack(m.target);
                clearFadeAttrs(m.target);
              }
            }
          }
        })
      : null;

  if (mo && document.body) {
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'data-no-scroll-fade'],
    });
  }

  const unsubPower = powerManager.subscribe((st) => {
    if (!st.sleeping) {
      tracked.forEach((el) => {
        if (el.isConnected) {
          scheduleUpdate(el);
        } else {
          untrack(el);
        }
      });
    }
  });

  if (document.body) {
    scanSubtree(document.body);
  }

  return () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    mo?.disconnect();
    ro?.disconnect();
    unsubPower();
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    tracked.clear();
    pendingUpdate.clear();
  };
}
