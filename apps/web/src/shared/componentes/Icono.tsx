const PATHS = {
  bell: "M2 18h20M4 15a8 8 0 0116 0H4ZM12 7V4M10 4h4",
  receipt: "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21zM9 8h6M9 12h4",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  down: "m6 9 6 6 6-6",
  back: "m11 5-7 7 7 7M4 12h16",
  check: "m4 13 5 5L20 6",
  close: "M6 6l12 12M6 18 18 6",
  clock: "M12 2a10 10 0 1 0 .01 0M12 6v6l4 2",
  search: "M10 3a7 7 0 1 0 .01 0M15 15l6 6",
  users:
    "M15 21v-2a6 5 0 0 0-12 0v2M9 3a4 4 0 1 0 .01 0M16 4a4 4 0 0 1 0 7M17 15q5 0 5 6",
  book: "M5 3h15v18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 18h17M8 8h7M8 12h5",
  table: "M3 6h18v4H3zM6 10 4 20M18 10l2 10M6 15h12",
  edit: "m3 21 5-1L21 7l-4-4L4 16zM14 6l4 4",
  key: "M7.5 8a4 4 0 1 0 .01 0M11.5 12h9.5M17 12v3M20 12v2.5",
  ban: "M12 3a9 9 0 1 0 .01 0M5.64 5.64l12.72 12.72",
  settings:
    "M4 7h10M18 7h2M14 5v4M4 17h4M12 17h8M8 15v4M4 12h12M20 12h0M16 10v4",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
} as const;

export type NombreIcono = keyof typeof PATHS;

export function Icono({ nombre }: { nombre: NombreIcono }) {
  return (
    <svg
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      viewBox="0 0 24 24"
    >
      <path d={PATHS[nombre]} />
    </svg>
  );
}
