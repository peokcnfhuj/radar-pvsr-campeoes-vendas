import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';

interface AiWorkingBannerProps {
  active: boolean;
  stages: string[];
  targetStoreLabel: string;
  onCancel?: () => void;
}

export function AiWorkingBanner({
  active,
  stages,
  targetStoreLabel,
  onCancel,
}: AiWorkingBannerProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [stageIndex, setStageIndex] = useState(0);

  useEffect(() => {
    if (!active) {
      setElapsedMs(0);
      setStageIndex(0);
      return;
    }

    const start = Date.now();
    setElapsedMs(0);
    setStageIndex(0);

    const timer = window.setInterval(() => {
      const diff = Date.now() - start;
      setElapsedMs(diff);
      const nextStage = Math.min(
        stages.length - 1,
        Math.floor(diff / 2400),
      );
      setStageIndex(nextStage);
    }, 100);

    return () => window.clearInterval(timer);
  }, [active, stages.length]);

  if (!active) return null;

  const secondsFormatted = (elapsedMs / 1000).toFixed(1).replace('.', ',');
  const currentStage = stages[stageIndex] || stages[0] || 'Consultando anúncios reais...';

  return (
    <section
      role="status"
      aria-live="polite"
      data-testid="ai-working-banner"
      className="my-6 rounded-xl border border-[#D4AF37]/35 bg-[#0E1014] p-4 sm:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#D4AF37]/30 bg-[#14171D] text-[#D4AF37]">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.14em] text-[#E8C96A]">
                <span
                  className="h-2 w-2 rounded-full bg-[#D4AF37]"
                  aria-hidden="true"
                />
                IA TRABALHANDO
              </span>
              <span className="text-xs text-[#6C7382]" aria-hidden="true">
                ·
              </span>
              <span className="text-xs text-[#9BA2B0] truncate">
                Fonte: {targetStoreLabel}
              </span>
            </div>
            <p className="text-sm sm:text-base font-medium text-[#E6E8EC]">
              {currentStage}
            </p>
            <p className="text-xs text-[#9BA2B0]">
              Consultando dados públicos reais — nenhum dado é inventado ou estimado.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0 border-t border-[#E6E8EC]/8 pt-3 sm:border-t-0 sm:pt-0">
          <div className="text-left sm:text-right">
            <span className="block text-[11px] text-[#9BA2B0]">Tempo decorrido</span>
            <span
              data-testid="ai-working-timer"
              className="font-mono-tabular text-base font-semibold text-[#E8C96A]"
            >
              {secondsFormatted} s
            </span>
          </div>

          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E8EC]/15 bg-[#14171D] px-3 py-2 text-xs font-medium text-[#E6E8EC] transition-colors hover:border-[#E6E8EC]/30 hover:bg-[#1C2029] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cancelar
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 h-1 w-full rounded-full bg-[#1B1F27] pvsr-scan-bar" />

      <ol className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
        {stages.map((stage, idx) => {
          const isCurrent = idx === stageIndex;
          const isDone = idx < stageIndex;
          return (
            <li
              key={stage}
              className={
                isCurrent
                  ? 'font-medium text-[#E8C96A]'
                  : isDone
                    ? 'text-[#E6E8EC]/80'
                    : 'text-[#6C7382]'
              }
            >
              {idx + 1}. {stage}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
