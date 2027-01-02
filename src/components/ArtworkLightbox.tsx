import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { X } from 'lucide-react';
import { OVERGLOW_EASE } from '../lib/motion';
import { usePlayerStore } from '../store/playerStore';

export const ArtworkLightbox: React.FC = () => {
  const lightboxImage = usePlayerStore((s) => s.lightboxImage);
  const closeLightbox = usePlayerStore((s) => s.closeLightbox);
  const prefReduceMotion = usePlayerStore((s) => s.glassPrefs.reduceMotion);
  const systemReduceMotion = useReducedMotion();
  const reduceMotion = Boolean(systemReduceMotion || prefReduceMotion);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeLightbox();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [lightboxImage, closeLightbox]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {lightboxImage && (
        <motion.div
          key="artwork-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxImage.title || 'Artwork preview'}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: OVERGLOW_EASE }}
          onClick={closeLightbox}
          className="fixed inset-0 z-[9999] flex flex-col items-center justify-center bg-black/75 backdrop-blur-2xl p-6 sm:p-10 select-none"
        >
          <button
            type="button"
            onClick={closeLightbox}
            title="Close (Esc)"
            aria-label="Close artwork preview"
            className="glass-pill fixed right-5 top-5 z-10 flex h-10 w-10 items-center justify-center rounded-full text-white/80 hover:text-white transition-transform active:scale-[0.95]"
          >
            <X className="h-5 w-5" />
          </button>

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.92 }}
            animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.24, ease: OVERGLOW_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-full max-w-full flex-col items-center gap-4"
          >
            <div className="relative overflow-hidden rounded-2xl border border-white/15 bg-black/40 shadow-[0_32px_96px_rgba(0,0,0,0.85)]">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.title || 'Artwork'}
                className="block max-h-[80vh] max-w-[88vw] object-contain"
              />
            </div>
            {(lightboxImage.title || lightboxImage.subtitle) && (
              <div className="max-w-[min(560px,86vw)] text-center space-y-0.5">
                {lightboxImage.title && (
                  <div className="truncate text-base font-bold text-white drop-shadow">
                    {lightboxImage.title}
                  </div>
                )}
                {lightboxImage.subtitle && (
                  <div className="truncate text-xs font-medium text-white/65">
                    {lightboxImage.subtitle}
                  </div>
                )}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
