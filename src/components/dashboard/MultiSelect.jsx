import { useState, useEffect, useRef } from 'react';
import { ChevronDown, Check } from 'lucide-react';

/**
 * Generic multi-select dropdown backed by a Set. Shared by the analytics
 * chart, camera wall, and reports filters so they all behave/look the same.
 * @param {{ options: {value:string,label:string}[], selected: Set<string>,
 *            onChange: (next:Set<string>)=>void, icon: React.ComponentType,
 *            label: string, allLabel: string }} props
 */
export default function MultiSelect({ options, selected, onChange, icon: Icon, label, allLabel, triggerClassName = '', align = 'left' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onOutsideClick = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [open]);

  const toggle = (value) => {
    const next = new Set(selected);
    next.has(value) ? next.delete(value) : next.add(value);
    onChange(next);
  };

  const triggerLabel = selected.size === 0
    ? allLabel
    : selected.size === 1
      ? options.find((o) => o.value === [...selected][0])?.label ?? [...selected][0]
      : `${selected.size} ${label} Dipilih`;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium
                   dark:bg-slate-800/80 bg-slate-200/80 dark:border-slate-700/50 border-slate-300/50
                   border dark:text-slate-300 text-slate-700 hover:border-sky-500/50 transition-colors ${triggerClassName}`}
      >
        {Icon && <Icon className="w-3 h-3 text-sky-400 flex-shrink-0" />}
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown className={`w-3 h-3 flex-shrink-0 ml-auto transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} mt-1.5 w-52 z-20 glass-card p-1.5 space-y-0.5 shadow-xl animate-fade-in max-h-64 overflow-y-auto`}>
          <button
            type="button"
            onClick={() => onChange(new Set())}
            className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-left transition-colors
                        ${selected.size === 0 ? 'bg-sky-500/15 text-sky-400' : 'hover:bg-slate-700/30 dark:text-slate-300 text-slate-700'}`}
          >
            <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0
                              ${selected.size === 0 ? 'bg-sky-500 border-sky-500' : 'border-slate-600'}`}>
              {selected.size === 0 && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
            </div>
            {allLabel}
          </button>
          <div className="h-px dark:bg-slate-700/50 bg-slate-300/50 my-1" />
          {options.map(({ value, label: optLabel }) => {
            const isChecked = selected.has(value);
            return (
              <button
                type="button"
                key={value}
                onClick={() => toggle(value)}
                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-left transition-colors
                            ${isChecked ? 'bg-sky-500/15 text-sky-400' : 'hover:bg-slate-700/30 dark:text-slate-300 text-slate-700'}`}
              >
                <div className={`w-3.5 h-3.5 rounded border flex items-center justify-center flex-shrink-0
                                  ${isChecked ? 'bg-sky-500 border-sky-500' : 'border-slate-600'}`}>
                  {isChecked && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
                </div>
                {optLabel}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
