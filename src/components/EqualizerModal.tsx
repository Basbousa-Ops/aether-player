import React, { useEffect } from 'react';
import { usePlayerStore } from '../store/playerStore';
import { EqualizerPanel } from './EqualizerPanel';

export const EqualizerModal: React.FC = () => {
  const eqOpen = usePlayerStore((s) => s.eqOpen);
  const setEqOpen = usePlayerStore((s) => s.setEqOpen);

  useEffect(() => {
    if (!eqOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setEqOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [eqOpen, setEqOpen]);

  if (!eqOpen) return null;

  return (
    <div
      onClick={() => setEqOpen(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="glass-modal aether-scroll w-full max-w-3xl max-h-[90%] overflow-y-auto rounded-3xl p-6 animate-fade-up"
      >
        <EqualizerPanel onClose={() => setEqOpen(false)} />
      </div>
    </div>
  );
};
