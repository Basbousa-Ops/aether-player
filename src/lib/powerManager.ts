import { useSyncExternalStore } from 'react';
import { listen } from '@tauri-apps/api/event';
import { api, isTauriEnv } from './tauri';

export interface PowerManagerState {
  windowLabel: 'main' | 'miniplayer';
  sleeping: boolean;
  reason: string;
  nativeOccluded: boolean;
  miniplayerVisible: boolean;
  deepSleepEnabled: boolean;
}

interface WindowPowerPayload {
  window?: string;
  occluded?: boolean;
  reason?: string;
  miniplayerVisible?: boolean;
}

type PowerListener = (state: PowerManagerState) => void;

function detectWindowLabel(): 'main' | 'miniplayer' {
  if (typeof window === 'undefined') return 'main';
  try {
    return new URLSearchParams(window.location.search).get('window') === 'miniplayer'
      ? 'miniplayer'
      : 'main';
  } catch {
    return 'main';
  }
}

function readDocumentHidden(): boolean {
  return typeof document !== 'undefined' && Boolean(document.hidden);
}

class PowerManager {
  private state: PowerManagerState;
  private listeners = new Set<PowerListener>();
  private panelListeners = new Set<(animating: boolean) => void>();
  private panelAnimating = false;
  private panelTimer: number | null = null;
  private initialized = false;
  private unlistenWindowPower: (() => void) | null = null;

  constructor() {
    const windowLabel = detectWindowLabel();
    const docHidden = readDocumentHidden();
    this.state = {
      windowLabel,
      sleeping: docHidden,
      reason: docHidden ? 'hidden' : 'visible',
      nativeOccluded: false,
      miniplayerVisible: false,
      deepSleepEnabled: true,
    };
    this.syncDomAttributes(this.state.sleeping);
    this.init();
  }

  private init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this.recomputeAndEmit({});
      });
    }

    if (isTauriEnv()) {
      void listen<WindowPowerPayload>('aether://window-power', (event) => {
        const payload = event.payload;
        if (!payload) return;

        const nextMiniplayerVisible =
          typeof payload.miniplayerVisible === 'boolean'
            ? payload.miniplayerVisible
            : this.state.miniplayerVisible;

        if (payload.window === this.state.windowLabel) {
          this.recomputeAndEmit({
            nativeOccluded: Boolean(payload.occluded),
            reason:
              typeof payload.reason === 'string'
                ? payload.reason
                : this.state.reason,
            miniplayerVisible: nextMiniplayerVisible,
          });
        } else if (nextMiniplayerVisible !== this.state.miniplayerVisible) {
          this.recomputeAndEmit({
            miniplayerVisible: nextMiniplayerVisible,
          });
        }
      })
        .then((fn) => {
          this.unlistenWindowPower = fn;
        })
        .catch(() => {});

      void api
        .getWindowPowerState(this.state.windowLabel)
        .then((res) => {
          if (!res) return;
          this.recomputeAndEmit({
            nativeOccluded: Boolean(res.occluded),
            reason: res.reason || 'visible',
            miniplayerVisible: Boolean(res.miniplayerVisible),
            deepSleepEnabled:
              typeof res.deep_sleep_enabled === 'boolean'
                ? res.deep_sleep_enabled
                : this.state.deepSleepEnabled,
          });
        })
        .catch(() => {});
    }
  }

  private syncDomAttributes(sleeping: boolean): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.classList.toggle('aether-deep-sleep', sleeping);
    if (sleeping) {
      root.setAttribute('data-window-hidden', 'true');
    } else {
      root.removeAttribute('data-window-hidden');
    }
  }

  private recomputeAndEmit(
    patch: Partial<Omit<PowerManagerState, 'windowLabel' | 'sleeping'>>
  ): void {
    const prev = this.state;
    const deepSleepEnabled = patch.deepSleepEnabled ?? prev.deepSleepEnabled;
    const nativeOccluded = patch.nativeOccluded ?? prev.nativeOccluded;
    const miniplayerVisible = patch.miniplayerVisible ?? prev.miniplayerVisible;
    const docHidden = readDocumentHidden();
    const sleeping = docHidden || (deepSleepEnabled && nativeOccluded);
    const reason = docHidden
      ? 'hidden'
      : deepSleepEnabled
        ? (patch.reason ?? prev.reason)
        : 'visible';

    if (
      sleeping === prev.sleeping &&
      reason === prev.reason &&
      nativeOccluded === prev.nativeOccluded &&
      miniplayerVisible === prev.miniplayerVisible &&
      deepSleepEnabled === prev.deepSleepEnabled
    ) {
      return;
    }

    const next: PowerManagerState = {
      windowLabel: prev.windowLabel,
      sleeping,
      reason,
      nativeOccluded,
      miniplayerVisible,
      deepSleepEnabled,
    };

    this.state = next;

    if (next.sleeping !== prev.sleeping) {
      this.syncDomAttributes(next.sleeping);
    }

    this.listeners.forEach((cb) => {
      try {
        cb(next);
      } catch {
        // isolate listener errors
      }
    });
  }

  isSleeping(): boolean {
    return this.state.sleeping;
  }

  isMiniplayerVisible(): boolean {
    return this.state.miniplayerVisible;
  }

  getState(): PowerManagerState {
    return this.state;
  }

  setDeepSleepEnabled(enabled: boolean): void {
    this.recomputeAndEmit({ deepSleepEnabled: Boolean(enabled) });
  }

  subscribe(cb: PowerListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  beginPanelTransition(ms = 260): void {
    if (typeof window === 'undefined') return;
    if (this.panelTimer !== null) {
      window.clearTimeout(this.panelTimer);
      this.panelTimer = null;
    }
    if (!this.panelAnimating) {
      this.panelAnimating = true;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.add('aether-panel-animating');
      }
      this.panelListeners.forEach((cb) => {
        try {
          cb(true);
        } catch {
          // isolate listener errors
        }
      });
    }
    this.panelTimer = window.setTimeout(() => {
      this.panelTimer = null;
      this.panelAnimating = false;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.remove('aether-panel-animating');
      }
      this.panelListeners.forEach((cb) => {
        try {
          cb(false);
        } catch {
          // isolate listener errors
        }
      });
    }, Math.max(0, ms));
  }

  isPanelAnimating(): boolean {
    return this.panelAnimating;
  }

  subscribePanelAnimating(cb: (animating: boolean) => void): () => void {
    this.panelListeners.add(cb);
    return () => {
      this.panelListeners.delete(cb);
    };
  }

  dispose(): void {
    if (this.unlistenWindowPower) {
      this.unlistenWindowPower();
      this.unlistenWindowPower = null;
    }
    if (this.panelTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.panelTimer);
      this.panelTimer = null;
    }
    this.panelAnimating = false;
    if (typeof document !== 'undefined') {
      document.documentElement.classList.remove('aether-panel-animating');
    }
    this.listeners.clear();
    this.panelListeners.clear();
  }
}

export const powerManager = new PowerManager();

export const beginPanelTransition = (ms = 260): void =>
  powerManager.beginPanelTransition(ms);

export const isPanelAnimating = (): boolean =>
  powerManager.isPanelAnimating();

export const subscribePanelAnimating = (
  cb: (animating: boolean) => void
): (() => void) => powerManager.subscribePanelAnimating(cb);

const subscribeSleeping = (onStoreChange: () => void) =>
  powerManager.subscribe(() => onStoreChange());

const getSleepingSnapshot = () => powerManager.isSleeping();

export function useWindowSleeping(): boolean {
  return useSyncExternalStore(
    subscribeSleeping,
    getSleepingSnapshot,
    getSleepingSnapshot
  );
}
