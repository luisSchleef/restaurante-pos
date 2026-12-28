import type { CSSProperties, ReactNode } from "react";

export function AnimatedContent({
  children,
  distance = 8,
  durationMs = 200,
  className = "",
}: {
  children: ReactNode;
  distance?: number;
  durationMs?: number;
  className?: string;
}) {
  const estilo = {
    "--rb-distance": `${distance}px`,
    "--rb-duration": `${durationMs}ms`,
  } as CSSProperties;

  return (
    <div className={`rb-animated-content ${className}`.trim()} style={estilo}>
      {children}
    </div>
  );
}
