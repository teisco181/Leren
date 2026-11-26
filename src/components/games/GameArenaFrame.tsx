import React from 'react';
import { motion } from 'motion/react';
import { GameSkin } from '../../lib/gameSkins';

interface GameArenaFrameProps {
  skin: GameSkin;
  children: React.ReactNode;
  className?: string;
}

/**
 * Shared animated arena container that wraps every solo and multiplayer game
 * stage with the active GameSkin backdrop, high-contrast surfaces, and
 * hardware-accelerated entrance/press micro-interactions.
 */
export const GameArenaFrame: React.FC<GameArenaFrameProps> = ({
  skin,
  children,
  className = '',
}) => {
  return (
    <motion.div
      key={skin.id}
      initial={{ opacity: 0.92, scale: 0.992 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className={`game-arena-root relative overflow-hidden rounded-2xl border p-4 sm:p-6 transition-colors duration-200 ${
        skin.isDarkArena ? 'dark game-arena-dark' : 'game-arena-light'
      } ${skin.frameClass} ${className}`}
    >
      <div
        className={`pointer-events-none absolute inset-0 opacity-60 ${skin.backdropClass}`}
        aria-hidden="true"
      />
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
};

/**
 * Lightweight CSS confetti celebration particles for victories & end screens.
 */
export const CelebrationParticles: React.FC<{ active?: boolean }> = ({ active = true }) => {
  if (!active) return null;
  const pieces = [
    { left: '8%', delay: '0s', color: '#f59e0b' },
    { left: '18%', delay: '0.25s', color: '#10b981' },
    { left: '29%', delay: '0.12s', color: '#38bdf8' },
    { left: '42%', delay: '0.35s', color: '#f43f5e' },
    { left: '56%', delay: '0.08s', color: '#8b5cf6' },
    { left: '68%', delay: '0.28s', color: '#22c55e' },
    { left: '80%', delay: '0.16s', color: '#eab308' },
    { left: '91%', delay: '0.4s', color: '#ec4899' },
  ];
  return (
    <div
      className="pointer-events-none absolute inset-x-0 top-0 h-36 overflow-hidden"
      aria-hidden="true"
    >
      {pieces.map((p, idx) => (
        <span
          key={idx}
          className="game-confetti-piece"
          style={{
            left: p.left,
            animationDelay: p.delay,
            backgroundColor: p.color,
          }}
        />
      ))}
    </div>
  );
};
