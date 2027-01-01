import { Globe, X } from 'lucide-react';
import { validateStoreUrl } from '../utils/radarLogic';

interface StoreLinkFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  onEnter?: () => void;
}

export function StoreLinkField({
  id,
  value,
  onChange,
  disabled = false,
  onEnter,
}: StoreLinkFieldProps) {
  const validation = validateStoreUrl(value);
  const hasValue = value.trim().length > 0;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-xs font-medium text-[#9BA2B0]"
        >
          Escolher site específico pelo link (opcional)
        </label>
        {hasValue && validation.valid && validation.domain && (
          <span className="text-xs text-[#E8C96A] tabular-nums">
            Busca direcionada para {validation.domain}
          </span>
        )}
      </div>

      <div className="relative flex items-center">
        <Globe
          className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#6C7382]"
          aria-hidden="true"
        />
        <input
          id={id}
          type="url"
          inputMode="url"
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onEnter && validation.valid) {
              e.preventDefault();
              onEnter();
            }
          }}
          placeholder="Colar link da loja (ex.: https://www.amazon.com.br) — vazio busca nos marketplaces"
          aria-invalid={hasValue && !validation.valid}
          aria-describedby={hasValue && !validation.valid ? `${id}-error` : undefined}
          className={`w-full rounded-lg border bg-[#0E1014] py-2.5 pl-10 pr-10 text-sm text-[#E6E8EC] placeholder:text-[#6C7382] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4AF37] disabled:opacity-60 ${
            hasValue && !validation.valid
              ? 'border-red-400/70'
              : hasValue && validation.valid
                ? 'border-[#D4AF37]/45'
                : 'border-[#E6E8EC]/12 hover:border-[#E6E8EC]/25'
          }`}
        />
        {hasValue && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange('')}
            aria-label="Limpar link da loja e voltar para busca geral"
            className="absolute right-2 flex h-7 w-7 items-center justify-center rounded-md text-[#9BA2B0] transition-colors hover:bg-[#1B1F27] hover:text-[#E6E8EC] focus-visible:outline-2 focus-visible:outline-[#D4AF37] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {hasValue && !validation.valid && validation.error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-red-400">
          {validation.error}
        </p>
      )}
    </div>
  );
}
