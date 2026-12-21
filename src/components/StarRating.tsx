import { Star, X } from 'lucide-react';
import { useState } from 'react';

interface StarRatingProps {
  value: number | null;
  onChange: (next: number | null) => void;
  size?: 'sm' | 'md';
  showClearLabel?: boolean;
  disabled?: boolean;
}

export function StarRating({
  value,
  onChange,
  size = 'sm',
  showClearLabel = false,
  disabled = false,
}: StarRatingProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const activeScore = hovered ?? value ?? 0;
  const iconClass = size === 'sm' ? 'h-4 w-4' : 'h-5 w-5';

  const handleSelect = (star: number) => {
    if (disabled) return;
    // Clicking the currently selected star clears the rating back to empty (null)
    if (value === star) {
      onChange(null);
    } else {
      onChange(star);
    }
  };

  return (
    <div className="inline-flex items-center gap-1.5" onMouseLeave={() => setHovered(null)}>
      <div className="inline-flex items-center gap-0.5" role="group" aria-label="Rating bintang">
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = star <= activeScore;
          return (
            <button
              key={star}
              type="button"
              disabled={disabled}
              onMouseEnter={() => setHovered(star)}
              onClick={() => handleSelect(star)}
              aria-label={`Beri ${star} bintang${value === star ? ' (klik lagi untuk mengosongkan)' : ''}`}
              aria-pressed={value === star}
              className="rounded p-0.5 text-[#D97706] transition-transform duration-150 hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] disabled:opacity-50 cursor-pointer"
            >
              <Star
                className={`${iconClass} ${
                  filled ? 'fill-[#D97706] text-[#D97706]' : 'fill-transparent text-slate-300'
                }`}
              />
            </button>
          );
        })}
      </div>

      {value !== null ? (
        <div className="inline-flex items-center gap-1">
          <span className="font-mono text-xs font-medium tabular-nums text-slate-700">
            {value}/5
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(null)}
            title="Kosongkan rating"
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] whitespace-nowrap cursor-pointer"
          >
            <X className="h-3 w-3" />
            {showClearLabel && <span>Kosongkan</span>}
          </button>
        </div>
      ) : (
        <span className="text-[11px] text-slate-400 whitespace-nowrap">Belum dinilai</span>
      )}
    </div>
  );
}
