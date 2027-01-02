import { useEffect, useState } from 'react';

const MOBILE_BREAKPOINT_PX = 768;

function detectMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const isNarrowViewport = window.innerWidth < MOBILE_BREAKPOINT_PX;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isAndroidOrMobileUa = /Android|iPhone|iPod|Mobile/i.test(ua);
  return isNarrowViewport || isAndroidOrMobileUa;
}

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobile());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT_PX - 1}px)`);
    const update = () => {
      setIsMobile(detectMobile());
    };
    update();
    window.addEventListener('resize', update);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
    }
    return () => {
      window.removeEventListener('resize', update);
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', update);
      }
    };
  }, []);

  return isMobile;
}
