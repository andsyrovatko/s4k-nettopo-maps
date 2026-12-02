import { useState, useEffect } from 'react';

export function checkIsMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return w < 768 || (h <= 500 && isCoarse);
}

export function useIsMobile(): { isMobile: boolean; isLandscape: boolean } {
  const [state, setState] = useState(() => ({
    isMobile: checkIsMobileViewport(),
    isLandscape: typeof window !== 'undefined' ? window.innerWidth > window.innerHeight : false,
  }));

  useEffect(() => {
    const update = () => {
      setState({
        isMobile: checkIsMobileViewport(),
        isLandscape: window.innerWidth > window.innerHeight,
      });
    };
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);

  return state;
}
