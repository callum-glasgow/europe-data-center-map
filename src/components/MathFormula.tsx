import { memo, useMemo } from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

interface MathFormulaProps {
  tex: string;
  display?: boolean;
  className?: string;
}

/**
 * Renders genuine LaTeX mathematics via KaTeX (stacked fractions, Computer Modern math
 * typography, Greek symbols, and aligned blocks) synchronously with zero layout shift.
 */
export const MathFormula = memo(function MathFormula({
  tex,
  display = false,
  className = '',
}: MathFormulaProps) {
  const html = useMemo(() => {
    return katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  }, [tex, display]);

  if (display) {
    return (
      <div
        className={`math-display overflow-x-auto text-slate-900 ${className}`}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }

  return (
    <span
      className={`math-inline text-slate-900 ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
