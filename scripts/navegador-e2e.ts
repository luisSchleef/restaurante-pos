import path from "node:path";

function candidatos(env: NodeJS.ProcessEnv): string[] {
  const nombres = [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "brave",
    "brave-browser",
    "brave-browser-stable",
    "microsoft-edge",
    "microsoft-edge-stable",
  ];
  if (process.platform === "darwin") {
    return ["Google Chrome", "Chromium", "Brave Browser", "Microsoft Edge"]
      .flatMap((nombre) =>
        ["/Applications", path.join(env.HOME || "/", "Applications")].map(
          (dir) => path.join(dir, `${nombre}.app`, "Contents/MacOS", nombre),
        ),
      )
      .concat(nombres);
  }
  if (process.platform === "win32") {
    return [
      "Google/Chrome/Application/chrome.exe",
      "Chromium/Application/chrome.exe",
      "BraveSoftware/Brave-Browser/Application/brave.exe",
      "Microsoft/Edge/Application/msedge.exe",
    ]
      .flatMap((exe) =>
        [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].flatMap(
          (dir) => (dir ? [path.join(dir, exe)] : []),
        ),
      )
      .concat(["chrome.exe", "brave.exe", "msedge.exe", "chromium.exe"]);
  }
  return [...nombres, "/opt/brave-bin/brave"];
}

export async function elegirNavegador(
  probar: (ruta?: string) => Promise<void>,
  env: NodeJS.ProcessEnv = process.env,
  buscar: (nombre: string) => string | null = Bun.which,
): Promise<string | undefined> {
  const manual = env.PLAYWRIGHT_BROWSER_PATH?.trim();
  if (manual) {
    await probar(manual);
    return manual;
  }
  const rutas = new Set(candidatos(env).map((nombre) => buscar(nombre)));
  for (const ruta of rutas) {
    if (!ruta) continue;
    try {
      await probar(ruta);
      return ruta;
    } catch {
      console.warn(
        `Playwright no pudo iniciar ${ruta}. Se probará otra opción.`,
      );
    }
  }
  try {
    await probar();
    return undefined;
  } catch (error) {
    throw new Error(
      `No se pudo iniciar un navegador compatible. Define PLAYWRIGHT_BROWSER_PATH o ejecuta bunx --bun playwright install chromium.\n${error}`,
    );
  }
}
