import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      colors: {
        // Platform Master Console tokens (Screens.txt exact design system)
        primary: {
          DEFAULT: "#005129",
          container: "#0e6b3a",
          fixed: "#a0f5b7",
          "fixed-dim": "#85d89c",
          foreground: "#ffffff",
        },
        "on-primary": "#ffffff",
        "on-primary-container": "#94e9ab",
        "on-primary-fixed": "#00210d",
        "on-primary-fixed-variant": "#00522a",
        surface: {
          DEFAULT: "#f5fbf5",
          dim: "#d5dcd6",
          bright: "#f5fbf5",
          variant: "#dee4df",
          tint: "#116c3b",
        },
        "surface-container-lowest": "#ffffff",
        "surface-container-low": "#eff5f0",
        "surface-container": "#e9efea",
        "surface-container-high": "#e4eae4",
        "surface-container-highest": "#dee4df",
        "inverse-surface": "#2c322e",
        "inverse-on-surface": "#ecf2ed",
        "inverse-primary": "#85d89c",
        "on-surface": "#171d1a",
        "on-surface-variant": "#3f4940",
        outline: {
          DEFAULT: "#6f7a70",
          variant: "#bfc9be",
        },
        "outline-variant": "#bfc9be",
        secondary: {
          DEFAULT: "#755b00",
          container: "#fed255",
          fixed: "#ffe08e",
          "fixed-dim": "#ecc246",
          foreground: "#ffffff",
        },
        "on-secondary": "#ffffff",
        "on-secondary-container": "#735a00",
        "on-secondary-fixed": "#241a00",
        "on-secondary-fixed-variant": "#584400",
        tertiary: {
          DEFAULT: "#153aa9",
          container: "#3654c2",
          fixed: "#dde1ff",
          "fixed-dim": "#b8c4ff",
        },
        "on-tertiary": "#ffffff",
        "on-tertiary-container": "#cdd5ff",
        "on-tertiary-fixed": "#001453",
        "on-tertiary-fixed-variant": "#173bab",
        error: {
          DEFAULT: "#ba1a1a",
          container: "#ffdad6",
        },
        "on-error": "#ffffff",
        "on-error-container": "#93000a",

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
        "code-sm": ["ui-monospace", "'SF Mono'", "'Courier New'", "monospace"],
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
