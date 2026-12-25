interface ArenaBackdropProps {
  variant?: 'login' | 'app';
}

export function ArenaBackdrop({ variant = 'app' }: ArenaBackdropProps) {
  const overlayClass =
    variant === 'login'
      ? 'bg-gradient-to-b from-[#14181F]/10 via-white/5 to-[#14181F]/22'
      : 'bg-gradient-to-b from-[#14181F]/18 via-[#14181F]/10 to-[#14181F]/30';

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden bg-[#14181F] transform-gpu"
    >
      <img
        src="/assets/aistudio/image_ce314589.png"
        alt=""
        decoding="async"
        className="w-full h-full object-cover object-center brightness-105 transform-gpu"
      />
      <div className={`absolute inset-0 ${overlayClass}`} />
    </div>
  );
}
