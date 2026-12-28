import type { CSSProperties } from "react";

const DIGITOS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

export function Counter({
  value,
  prefix = "",
  suffix = "",
  locale = "es-CL",
  className = "",
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  locale?: string;
  className?: string;
}) {
  const seguro = Number.isFinite(value) ? value : 0;
  const texto = seguro.toLocaleString(locale);
  const completo = `${prefix}${texto}${suffix}`;
  const chars = Array.from(texto);

  return (
    <span className={`rb-counter ${className}`.trim()}>
      <span className="sr-only">{completo}</span>
      <span className="rb-counter-visual" aria-hidden="true">
        {prefix ? <span className="rb-counter-static">{prefix}</span> : null}
        {chars.map((ch, idx) => {
          const posDesdeDerecha = chars.length - idx;
          if (ch >= "0" && ch <= "9") {
            const estilo = { "--digit": Number(ch) } as CSSProperties;
            return (
              <span key={`d-${posDesdeDerecha}`} className="rb-counter-digit">
                <span className="rb-counter-track" style={estilo}>
                  {DIGITOS.map((d) => (
                    <span key={d} className="rb-counter-cell">
                      {d}
                    </span>
                  ))}
                </span>
              </span>
            );
          }
          return (
            <span key={`s-${posDesdeDerecha}`} className="rb-counter-static">
              {ch}
            </span>
          );
        })}
        {suffix ? <span className="rb-counter-static">{suffix}</span> : null}
      </span>
    </span>
  );
}
