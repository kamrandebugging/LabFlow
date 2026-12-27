import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

/** A console colour that still takes Tailwind's opacity, e.g. `bg-primary/10`. */
const consoleColor = (name: string): string =>
  `color-mix(in srgb, var(--console-${name}) calc(<alpha-value> * 100%), transparent)`;

const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      colors: {
        // Platform console. Values live in theme/tokens.css, light and dark.
        primary: {
          DEFAULT: consoleColor("primary"),
          container: consoleColor("primary-container"),
          fixed: consoleColor("primary-fixed"),
          "fixed-dim": consoleColor("primary-fixed-dim"),
          foreground: consoleColor("on-primary"),
        },
        "on-primary": consoleColor("on-primary"),
        "on-primary-container": consoleColor("on-primary-container"),
        "on-primary-fixed": consoleColor("on-primary-fixed"),
        "on-primary-fixed-variant": consoleColor("on-primary-fixed-variant"),
        surface: {
          DEFAULT: consoleColor("surface"),
          dim: consoleColor("surface-dim"),
          bright: consoleColor("surface"),
          variant: consoleColor("surface-container-highest"),
          tint: consoleColor("primary"),
        },
        "surface-container-lowest": consoleColor("surface-container-lowest"),
        "surface-container-low": consoleColor("surface-container-low"),
        "surface-container": consoleColor("surface-container"),
        "surface-container-high": consoleColor("surface-container-high"),
        "surface-container-highest": consoleColor("surface-container-highest"),
        "inverse-surface": consoleColor("inverse-surface"),
        "inverse-on-surface": consoleColor("inverse-on-surface"),
        "inverse-primary": consoleColor("inverse-primary"),
        "on-surface": consoleColor("on-surface"),
        "on-surface-variant": consoleColor("on-surface-variant"),
        outline: {
          DEFAULT: consoleColor("outline"),
          variant: consoleColor("outline-variant"),
        },
        "outline-variant": consoleColor("outline-variant"),
        secondary: {
          DEFAULT: consoleColor("secondary"),
          container: consoleColor("secondary-container"),
          fixed: consoleColor("secondary-fixed"),
          "fixed-dim": consoleColor("secondary-fixed-dim"),
          foreground: consoleColor("on-secondary"),
        },
        "on-secondary": consoleColor("on-secondary"),
        "on-secondary-container": consoleColor("on-secondary-container"),
        "on-secondary-fixed": consoleColor("on-secondary-fixed"),
        "on-secondary-fixed-variant": consoleColor(
          "on-secondary-fixed-variant",
        ),
        tertiary: {
          DEFAULT: consoleColor("tertiary"),
          container: consoleColor("tertiary-container"),
          fixed: consoleColor("tertiary-fixed"),
          "fixed-dim": consoleColor("tertiary-fixed-dim"),
        },
        "on-tertiary": consoleColor("on-tertiary"),
        "on-tertiary-container": consoleColor("on-tertiary-container"),
        "on-tertiary-fixed": consoleColor("on-tertiary-fixed"),
        "on-tertiary-fixed-variant": consoleColor("on-tertiary-fixed-variant"),
        error: {
          DEFAULT: consoleColor("error"),
          container: consoleColor("error-container"),
        },
        "on-error": consoleColor("on-error"),
        "on-error-container": consoleColor("on-error-container"),

        // Brand tokens for Marketing Hero & Logos
        emerald: {
          DEFAULT: "#0E6B3A",
          hover: "#0A522C",
          light: "#E7F3EC",
        },
        paper: "#FAF9F6",
        gold: {
          DEFAULT: "#C9A227",
          light: "#FBF7EB",
        },
        ink: {
          DEFAULT: "#101613",
          muted: "#4A5568",
        },

        // Tenant UI tokens
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "#f5fbf5",
        foreground: "hsl(var(--foreground))",
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      borderRadius: {
        DEFAULT: "0.125rem",
        lg: "0.25rem",
        xl: "0.5rem",
        full: "0.75rem",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      spacing: {
        "space-2xs": "0.125rem",
        "space-xs": "0.25rem",
        "space-sm": "0.5rem",
        "space-md": "0.75rem",
        "space-lg": "1rem",
        "space-xl": "1.5rem",
        "space-2xl": "2rem",
        gutter: "1rem",
        "gutter-compact": "0.5rem",
        margin: "1.5rem",
        "margin-mobile": "0.75rem",
      },
      fontFamily: {
        "headline-xl": ["Plus Jakarta Sans", "Urbanist", "sans-serif"],
        "headline-lg": ["Plus Jakarta Sans", "Urbanist", "sans-serif"],
        "headline-md": ["Plus Jakarta Sans", "Urbanist", "sans-serif"],
        "headline-sm": ["Plus Jakarta Sans", "Urbanist", "sans-serif"],
        "title-md": ["Urbanist", "sans-serif"],
        "title-sm": ["Urbanist", "sans-serif"],
        "body-md": ["Urbanist", "sans-serif"],
        "body-sm": ["Urbanist", "sans-serif"],
        "body-xs": ["Urbanist", "sans-serif"],
        "label-md": ["Urbanist", "sans-serif"],
        "label-sm": ["Urbanist", "sans-serif"],
        "code-sm": ["var(--font-mono)"],
        mono: ["var(--font-mono)"],
        heading: ["'Plus Jakarta Sans'", "sans-serif"],
        body: ["'Urbanist'", "sans-serif"],
        urdu: ["'Noto Sans Arabic'", "'Segoe UI'", "system-ui", "sans-serif"],
        "urdu-reading": ["'Noto Naskh Arabic'", "'Noto Sans Arabic'", "serif"],
        "urdu-display": [
          "'Noto Nastaliq Urdu'",
          "'Noto Naskh Arabic'",
          "serif",
        ],
      },
      fontSize: {
        "headline-xl": [
          "2rem",
          {
            lineHeight: "2.5rem",
            letterSpacing: "-0.025em",
            fontWeight: "800",
          },
        ],
        "headline-lg": [
          "1.5rem",
          { lineHeight: "2rem", letterSpacing: "-0.02em", fontWeight: "800" },
        ],
        "headline-md": [
          "1.25rem",
          {
            lineHeight: "1.75rem",
            letterSpacing: "-0.015em",
            fontWeight: "800",
          },
        ],
        "headline-sm": [
          "1.125rem",
          { lineHeight: "1.5rem", letterSpacing: "-0.01em", fontWeight: "700" },
        ],
        "title-md": [
          "1rem",
          { lineHeight: "1.5rem", letterSpacing: "-0.01em", fontWeight: "600" },
        ],
        "title-sm": [
          "0.875rem",
          { lineHeight: "1.25rem", letterSpacing: "0em", fontWeight: "600" },
        ],
        "body-md": [
          "0.875rem",
          { lineHeight: "1.375rem", letterSpacing: "0em", fontWeight: "400" },
        ],
        "body-sm": [
          "0.8125rem",
          { lineHeight: "1.25rem", letterSpacing: "0em", fontWeight: "400" },
        ],
        "body-xs": [
          "0.75rem",
          { lineHeight: "1rem", letterSpacing: "0em", fontWeight: "400" },
        ],
        "label-md": [
          "0.8125rem",
          {
            lineHeight: "1.125rem",
            letterSpacing: "0.01em",
            fontWeight: "500",
          },
        ],
        "label-sm": [
          "0.75rem",
          { lineHeight: "1rem", letterSpacing: "0.02em", fontWeight: "600" },
        ],
        "code-sm": [
          "0.75rem",
          { lineHeight: "1rem", letterSpacing: "0.03em", fontWeight: "500" },
        ],
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
