import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { APPLE_EASE } from '../lib/motion';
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

  return (
    <AnimatePresence>
      {eqOpen && (
        <motion.div
          onClick={() => setEqOpen(false)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: APPLE_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <motion.div
            onClick={(e) => e.stopPropagation()}
            initial={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            animate={{ opacity: 1, scale: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.95, y: 6, filter: 'blur(2px)' }}
            transition={{ duration: 0.22, ease: APPLE_EASE }}
            className="glass-modal flex w-full max-w-3xl max-h-[90%] flex-col overflow-hidden rounded-3xl"
          >
            <div className="aether-scroll flex-1 min-h-0 overflow-y-auto p-6">
              <EqualizerPanel onClose={() => setEqOpen(false)} />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
