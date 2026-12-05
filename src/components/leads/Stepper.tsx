import { useEffect, useRef, useState } from "react";
import { CheckIcon } from "@/components/stock/icons";

// The heading of a stepped form takes focus when the step changes (not on the first render), so a screen reader hears where it is. For the
// dashboard's steps; the website's forms do it in useSteps, which also waits for a field being typed in.
export function useStepHeading(step: number) {
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) heading.current?.focus();
    moved.current = true;
  }, [step]);
  return heading;
}

// A step's section eases in when the step changes, but not the one first shown: on a hard load it is the server's first paint (as Fresh).
export function useStepFade(step: number) {
  const [first, setFirst] = useState<number | null>(step);
  if (first !== null && step !== first) setFirst(null);
  return first === null ? "transition-opacity duration-200 ease-out starting:opacity-0" : "";
}

// The progress of a stepped form: a numbered dot per step joined by a line, each with its name (#300). On a phone the names sit under
// their dots, in equal columns, so all of them are read at once; from 640px beside them, in a row. The current step's heading follows,
// for screen readers (it takes focus when the step changes, so `headingRef` is the form's): the names on screen already say it.
export function Stepper({ titles, step, headingRef }: { titles: string[]; step: number; headingRef: React.Ref<HTMLHeadingElement> }) {
  const last = titles.length - 1;
  return (
    <>
      <ol aria-label="Progress" className="grid auto-cols-fr grid-flow-col sm:flex sm:flex-wrap sm:items-center sm:gap-2">
        {titles.map((title, i) => (
          <li key={title} aria-current={i === step ? "step" : undefined} className="relative flex min-w-0 flex-col items-center sm:flex-1 sm:flex-row sm:gap-2 sm:last:flex-none">
            <span className="flex min-w-0 flex-col items-center gap-1.5 px-0.5 text-center sm:flex-row sm:gap-3 sm:px-0 sm:text-left">
              <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-meta font-semibold transition-colors duration-200 ${i < step ? "bg-accent text-on-accent" : i === step ? "bg-text text-ink" : "bg-hairline text-text-2"}`}>
                {i < step ? <CheckIcon className="size-4" /> : i + 1}
              </span>
              <span className={`text-[0.75rem] leading-tight [overflow-wrap:anywhere] sm:text-meta ${i === step ? "font-semibold" : "text-text-2"}`}>{title}</span>
            </span>
            {/* On a phone the line runs from this dot to the next one, across the gap between their columns. */}
            {i < last && <span aria-hidden="true" className={`h-px transition-colors duration-200 max-sm:absolute max-sm:left-[calc(50%+1.25rem)] max-sm:top-4 max-sm:w-[calc(100%-2.5rem)] sm:flex-1 ${i < step ? "bg-accent" : "bg-hairline"}`} />}
          </li>
        ))}
      </ol>
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        Step {step + 1} of {titles.length}: {titles[step]}
      </h2>
    </>
  );
}
