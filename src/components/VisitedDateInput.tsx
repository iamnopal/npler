import { Calendar, X } from 'lucide-react';
import { useRef } from 'react';

interface VisitedDateControlProps {
  value?: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
}

const MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function formatVisitedDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const year = Number(parts[0]);
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!year || monthIdx < 0 || monthIdx > 11 || !day) return isoDate;
  return `${day} ${MONTHS_ID[monthIdx]} ${year}`;
}

export function VisitedDateControl({
  value,
  onChange,
  disabled = false,
}: VisitedDateControlProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const current = value || '';

  const openPicker = () => {
    if (disabled) return;
    const el = inputRef.current;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // fallback to focus/click below
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div className="inline-flex items-center gap-1.5 text-[11px]">
      <input
        ref={inputRef}
        type="date"
        value={current}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value ? e.target.value : null)}
        aria-label="Tanggal dikunjungi"
        className="sr-only"
      />

      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className={`inline-flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] disabled:opacity-50 cursor-pointer ${
          current
            ? 'text-emerald-700 hover:bg-emerald-50 font-medium'
            : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
        }`}
      >
        <Calendar className="h-3.5 w-3.5 shrink-0" />
        <span className="whitespace-nowrap">
          {current ? `Dikunjungi ${formatVisitedDate(current)}` : 'Sudah dikunjungi? Isi tanggal'}
        </span>
      </button>

      {current && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(null)}
          title="Kosongkan tanggal kunjungan"
          aria-label="Kosongkan tanggal kunjungan"
          className="inline-flex items-center rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}
