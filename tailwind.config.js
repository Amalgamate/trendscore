/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-family-sans)'],
        mono: ['var(--font-family-mono)'],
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
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        brand: {
          dark: '#111827',
          teal: 'rgb(var(--brand-secondary-rgb, 13 148 136) / <alpha-value>)',
          purple: 'rgb(var(--brand-primary-rgb, 3 11 130) / <alpha-value>)',
          yellow: '#F59E0B',
          light: '#F9FAFB',
        },
        /*
         * Agenda palette — the Planner timeline.
         *
         * A five-step traffic scale used by the year rail and the agenda list.
         * It exists because those two components need to say "how far along /
         * how urgent" with a single dot, which the six semantic event tones in
         * plannerEventTone.js cannot express — a term opening and an exam are
         * both "important", but only one of them is time-critical.
         *
         * Registered here rather than inlined as hex so the timeline is
         * rethemeable from one file, and so `text-agenda-*` / `bg-agenda-*` /
         * `border-agenda-*` all stay in the JIT's reach.
         *
         *   emerald  done, settled, safe        #10b981
         *   lime     in progress, on track      #84cc16
         *   amber    approaching, watch         #f59e0b
         *   orange   soon, needs attention      #f97316
         *   red      overdue, missed            #ef4444
         *
         * Each has a `soft` tint for row backgrounds and a `line` for the
         * connector rail, so a row can be tinted without a second colour.
         */
        agenda: {
          emerald: { DEFAULT: '#10b981', soft: '#ecfdf5', line: '#a7f3d0' },
          lime: { DEFAULT: '#84cc16', soft: '#f7fee7', line: '#d9f99d' },
          amber: { DEFAULT: '#f59e0b', soft: '#fffbeb', line: '#fde68a' },
          orange: { DEFAULT: '#f97316', soft: '#fff7ed', line: '#fed7aa' },
          red: { DEFAULT: '#ef4444', soft: '#fef2f2', line: '#fecaca' },
          slate: { DEFAULT: '#94a3b8', soft: '#f8fafc', line: '#e2e8f0' },
        },
      },
      /*
       * Weight cap: the heaviest weight the UI may use is semibold (600).
       *
       * The app previously used font-black (900) ~836 times and
       * font-extrabold (800) ~125 times. On a geometric face like Outfit the
       * stroke contrast is low, so 800/900 read as blunt slabs rather than
       * emphasis — and on the dense planner and roster screens they blew the
       * text out of its row. Capping the scale here (rather than rewriting
       * ~2,000 call sites) keeps the rule in one place and makes
       * `font-bold` mean the same thing everywhere.
       */
      fontWeight: {
        light: 300,
        normal: 400,
        medium: 500,
        semibold: 600,
        bold: 600,
        extrabold: 600,
        black: 600,
      },
      /*
       * Type scale — the single source of truth for text size.
       *
       * Values live as CSS vars in src/design-system/typography.css; this maps
       * them to utilities. `text-body`, `text-heading`, … are the preferred
       * names because they say what the text IS, not how big it is.
       *
       * The Tailwind default names are deliberately re-pointed at the same
       * steps so existing `text-sm` / `text-base` call sites (7,000+) inherit
       * the system instead of running on a parallel scale. `xs` and `sm` both
       * land on 14px and 13px respectively — see the note in the CSS file for
       * why the old 12px/14px/16px trio was collapsed.
       */
      fontSize: {
        micro: ['var(--text-micro)', { lineHeight: '1.4' }],
        caption: ['var(--text-caption)', { lineHeight: '1.45' }],
        label: ['var(--text-label)', { lineHeight: '1.45', letterSpacing: '0.04em' }],
        'body-sm': ['var(--text-body-sm)', { lineHeight: '1.5' }],
        body: ['var(--text-body)', { lineHeight: '1.55' }],
        'body-lg': ['var(--text-body-lg)', { lineHeight: '1.6' }],
        title: ['var(--text-title)', { lineHeight: '1.4', letterSpacing: '-0.005em' }],
        heading: ['var(--text-heading)', { lineHeight: '1.3', letterSpacing: '-0.01em' }],
        display: ['var(--text-display)', { lineHeight: '1.2', letterSpacing: '-0.015em' }],

        /*
         * Legacy aliases — keep existing call sites on the same scale.
         *
         * The ordering must stay monotonic: `text-xs` smaller than `text-sm`
         * smaller than `text-base`. Tailwind's convention is xs=12, sm=14,
         * base=16, and ~7,000 call sites were written against that assumption
         * — code that sets `text-xs` on a caption and `text-sm` on the body
         * relies on xs being the smaller of the two. Mapping xs to 14px and sm
         * to 13px inverted that, so xs=13 / sm=14 here.
         */
        xs: ['var(--text-body-sm)', { lineHeight: '1.5' }],
        sm: ['var(--text-body)', { lineHeight: '1.55' }],
        base: ['var(--text-body-lg)', { lineHeight: '1.6' }],
        lg: ['var(--text-title)', { lineHeight: '1.4', letterSpacing: '-0.005em' }],
        xl: ['var(--text-title)', { lineHeight: '1.4', letterSpacing: '-0.005em' }],
        '2xl': ['var(--text-heading)', { lineHeight: '1.3', letterSpacing: '-0.01em' }],
        '3xl': ['var(--text-display)', { lineHeight: '1.2', letterSpacing: '-0.015em' }],
      },
      borderRadius: {
        /* Tie to :root --radius (0 = square corners app-wide); rounded-full unchanged */
        DEFAULT: "var(--radius)",
        sm: "max(0px, calc(var(--radius) - 4px))",
        md: "max(0px, calc(var(--radius) - 2px))",
        lg: "var(--radius)",
        xl: "var(--radius)",
        "2xl": "var(--radius)",
        "3xl": "var(--radius)",
      },
      /* Flat surfaces: no elevation from default shadow scale (arbitrary shadow-[…] still handled in index.css) */
      boxShadow: {
        sm: "none",
        DEFAULT: "none",
        md: "none",
        lg: "none",
        xl: "none",
        "2xl": "none",
        inner: "none",
      },
      animation: {
        marquee: 'marquee 25s linear infinite',
        float: 'float 6s ease-in-out infinite',
        'float-delayed': 'float 6s ease-in-out 3s infinite',
        'pulse-slow': 'pulse 4s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
      keyframes: {
        marquee: {
          '0%': { transform: 'translateX(0%)' },
          '100%': { transform: 'translateX(-100%)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-20px)' },
        },
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      }
    },
  },
  plugins: [require("tailwindcss-animate")],
}
