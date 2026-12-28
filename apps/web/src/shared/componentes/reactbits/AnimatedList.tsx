import type { CSSProperties, ReactNode } from "react";

export function AnimatedList<T>({
  items,
  getKey,
  renderItem,
  staggerMs = 24,
  maxDelayMs = 120,
  className = "",
  itemClassName = "",
}: {
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  staggerMs?: number;
  maxDelayMs?: number;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <div className={`rb-list ${className}`.trim()}>
      {items.map((item, idx) => {
        const delay = Math.min(idx * staggerMs, maxDelayMs);
        const estilo = { "--rb-delay": `${delay}ms` } as CSSProperties;
        return (
          <div
            key={getKey(item, idx)}
            className={`rb-list-item ${itemClassName}`.trim()}
            style={estilo}
          >
            {renderItem(item, idx)}
          </div>
        );
      })}
    </div>
  );
}
