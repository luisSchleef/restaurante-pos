import {
  createTheme,
  type ActionIconFactory,
  type BadgeFactory,
  type ButtonFactory,
  type CSSVariablesResolver,
  type ExtendComponent,
  type FactoryPayload,
  type MantineThemeComponent,
  type ModalFactory,
  type PasswordInputFactory,
  type TextInputFactory,
} from "@mantine/core";

// Evita importar componentes en runtime solo para registrar sus defaults del tema.
function extenderComponente<P extends FactoryPayload>(
  config: ExtendComponent<P>,
): MantineThemeComponent {
  return config;
}

export const theme = createTheme({
  fontFamily: "Archivo, Arial, sans-serif",
  headings: { fontWeight: "700" },
  primaryColor: "navy",
  colors: {
    navy: [
      "#edf3fa",
      "#dce6f2",
      "#b9cde2",
      "#90adcb",
      "#6082a6",
      "#385b7d",
      "#14263b",
      "#0e2035",
      "#091a2d",
      "#04101f",
    ],
  },
  defaultRadius: "md",
  cursorType: "pointer",
  respectReducedMotion: true,
  components: {
    Button: extenderComponente<ButtonFactory>({
      defaultProps: { size: "md" },
      styles: { root: { minHeight: 48 }, label: { whiteSpace: "normal" } },
    }),
    ActionIcon: extenderComponente<ActionIconFactory>({
      defaultProps: { size: 48 },
    }),
    TextInput: extenderComponente<TextInputFactory>({
      defaultProps: { size: "md" },
    }),
    PasswordInput: extenderComponente<PasswordInputFactory>({
      defaultProps: { size: "md" },
      styles: {
        section: { width: 48 },
        input: { paddingInlineEnd: 52 },
        visibilityToggle: {
          width: 48,
          height: 48,
          minWidth: 48,
          minHeight: 48,
        },
      },
    }),
    Badge: extenderComponente<BadgeFactory>({
      defaultProps: { tt: "none", size: "lg" },
    }),
    Modal: extenderComponente<ModalFactory>({
      defaultProps: {
        centered: true,
        radius: "lg",
        padding: "lg",
        size: "sm",
        closeButtonProps: {
          "aria-label": "Cerrar",
          size: 48,
        },
        overlayProps: { color: "#14263b", backgroundOpacity: 0.58 },
      },
      styles: {
        title: {
          fontSize: "19px",
          fontWeight: 700,
          overflowWrap: "anywhere",
        },
        header: { backgroundColor: "white" },
      },
    }),
  },
});

export const variables: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    "--mantine-color-placeholder": "var(--muted)",
    "--mantine-color-text": "var(--ink)",
    "--mantine-color-dimmed": "var(--muted)",
    "--mantine-color-default-border": "var(--line)",
  },
  dark: {},
});
