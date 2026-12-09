import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      fontFamily: {
        heading: ['"Zilla Slab"', 'Georgia', '"Times New Roman"', 'serif'],
        body: ['"Roboto"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Exo 2"', 'system-ui', 'sans-serif'],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        status: {
          draft: {
            DEFAULT: "hsl(var(--status-draft) / <alpha-value>)",
            foreground: "hsl(var(--status-draft-fg) / <alpha-value>)",
          },
          "registration-open": {
            DEFAULT: "hsl(var(--status-registration-open) / <alpha-value>)",
            foreground: "hsl(var(--status-registration-open-fg) / <alpha-value>)",
          },
          "registration-closed": {
            DEFAULT: "hsl(var(--status-registration-closed) / <alpha-value>)",
            foreground: "hsl(var(--status-registration-closed-fg) / <alpha-value>)",
          },
          "open-for-capture": {
            DEFAULT: "hsl(var(--status-open-for-capture) / <alpha-value>)",
            foreground: "hsl(var(--status-open-for-capture-fg) / <alpha-value>)",
          },
          "open-for-scoring": {
            DEFAULT: "hsl(var(--status-open-for-scoring) / <alpha-value>)",
            foreground: "hsl(var(--status-open-for-scoring-fg) / <alpha-value>)",
          },
          "in-progress": {
            DEFAULT: "hsl(var(--status-in-progress) / <alpha-value>)",
            foreground: "hsl(var(--status-in-progress-fg) / <alpha-value>)",
          },
          completed: {
            DEFAULT: "hsl(var(--status-completed) / <alpha-value>)",
            foreground: "hsl(var(--status-completed-fg) / <alpha-value>)",
          },
          archived: {
            DEFAULT: "hsl(var(--status-archived) / <alpha-value>)",
            foreground: "hsl(var(--status-archived-fg) / <alpha-value>)",
          },
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
          header: "hsl(var(--sidebar-header))",
          "header-foreground": "hsl(var(--sidebar-header-foreground))",
          "header-border": "hsl(var(--sidebar-header-border))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: {
            height: "0",
          },
          to: {
            height: "var(--radix-accordion-content-height)",
          },
        },
        "accordion-up": {
          from: {
            height: "var(--radix-accordion-content-height)",
          },
          to: {
            height: "0",
          },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config;
