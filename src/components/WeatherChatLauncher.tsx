import type { FC } from 'react';
import { MessageSquare } from 'lucide-react';

interface WeatherChatLauncherProps {
  onOpen: () => void;
  alertCount: number;
}

export const WeatherChatLauncher: FC<WeatherChatLauncherProps> = ({
  onOpen,
  alertCount,
}) => {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Open Weather Assistant chat"
      className="sky-pressable lg-ask-ai-pill fixed z-[60] right-4 bottom-[96px] md:right-6 md:bottom-6 h-11 px-4 rounded-full inline-flex items-center justify-center gap-2 text-[13.5px] font-semibold whitespace-nowrap hover:brightness-110 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-95" aria-hidden="true" />
      <span className="hidden sm:inline">Ask AI</span>
      {alertCount > 0 ? (
        <span
          aria-label={`${alertCount} active ${alertCount === 1 ? 'alert' : 'alerts'}`}
          className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] font-mono-num font-semibold bg-white/25 border border-white/45 text-white"
        >
          {alertCount}
        </span>
      ) : (
        <span
          aria-hidden="true"
          className="w-2 h-2 rounded-full bg-white/70 ring-2 ring-white/25"
        />
      )}
    </button>
  );
};
