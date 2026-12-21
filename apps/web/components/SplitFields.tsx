'use client';

import { useEffect, useRef, useState } from 'react';

/** "I paid for others": rows for who owes how much. Submitted with the add-expense form. */
export function SplitFields() {
  const [on, setOn] = useState(false);
  const [rows, setRows] = useState([0]);
  const next = useRef(1);
  const box = useRef<HTMLDivElement>(null);

  // The form clears itself after a successful save; clear this section with it.
  useEffect(() => {
    const form = box.current?.closest('form');
    const reset = () => {
      setOn(false);
      setRows([0]);
    };
    form?.addEventListener('reset', reset);
    return () => form?.removeEventListener('reset', reset);
  }, []);

  return (
    <div ref={box} className="flex flex-col gap-3 sm:col-span-2 lg:col-span-3">
      <label className="flex min-h-[44px] items-center gap-3">
        <input type="checkbox" name="split" checked={on} onChange={(e) => setOn(e.target.checked)} className="h-5 w-5 accent-[#10B981]" />
        I paid for others (they owe me)
      </label>

      {on && (
        <fieldset className="flex flex-col gap-3 border-2 border-dashed border-track p-3">
          <legend className="px-1 text-muted">Who owes you, and how much?</legend>
          {rows.map((key, i) => (
            <div key={key} className="flex flex-wrap items-end gap-3">
              <div className="min-w-[160px] flex-1">
                <label htmlFor={`split-person-${key}`} className="px-label">Person {i + 1}</label>
                <input id={`split-person-${key}`} name="splitPerson" maxLength={40} placeholder="Mia" className="px-input" />
              </div>
              <div className="w-40">
                <label htmlFor={`split-amount-${key}`} className="px-label">Owes (₱)</label>
                <input id={`split-amount-${key}`} name="splitAmount" inputMode="decimal" placeholder="200.00" className="px-input" />
              </div>
              {rows.length > 1 && (
                <button type="button" onClick={() => setRows((r) => r.filter((k) => k !== key))} aria-label={`Remove person ${i + 1}`} className="min-h-[44px] px-2 text-over underline">
                  Remove
                </button>
              )}
            </div>
          ))}
          <div>
            <button type="button" onClick={() => setRows((r) => [...r, next.current++])} className="px-btn">+ Add another person</button>
          </div>
          <p className="text-muted">Shares can add up to at most what you paid. Your own share isn&apos;t tracked.</p>
        </fieldset>
      )}
    </div>
  );
}
