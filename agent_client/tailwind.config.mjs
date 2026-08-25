import daisyui from 'daisyui'
import tailwindcssAnimate from 'tailwindcss-animate'
import typography from '@tailwindcss/typography'

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Kantumruy Pro', 'Noto Sans Khmer', 'Roboto', 'sans-serif'],
        body: ['Kantumruy Pro', 'Noto Sans Khmer', 'Roboto', 'sans-serif'],
        heading: ['Kantumruy Pro', 'Noto Sans Khmer', 'Roboto', 'sans-serif'],
      },
      fontSize: {
        sm: '0.875rem',
        base: '1rem',
        lg: '1.125rem',
        xl: '1.25rem',
        '2xl': '1.5rem',
        '3xl': '1.875rem',
        regular: ['20px', '28px'],
        bold: ['36px', 'auto'],
        'large-medium': ['40px', 'auto'],
        '24-medium': ['24px', 'auto'],
        shadow: ['16px', 'auto'],
        small: ['16px', 'auto'],
        'dark-brown-small': ['15px', 'auto'],
      },
      fontWeight: {
        regular: '400',
        medium: '500',
        bold: '700',
      },
      colors: {
        background: '#FFFFFF',
        sidebar: '#ECECEC',
        brand: {
          DEFAULT: '#A53C6F',
          20: '#EDD8E2',
        },
        primary: {
          DEFAULT: '#A53C6F',
          50: '#F7E9F0',
          100: '#EDD8E2',
          200: '#DAB1C5',
          300: '#C78AA8',
          400: '#B4638B',
          500: '#A53C6F',
          600: '#8C315B',
          700: '#732647',
          800: '#5A1B33',
          900: '#41101F',
        },
        'dark-gray': '#535353',
        'shadow-gray': '#D9D9D9',
        black: '#000000',
        white: '#FFFFFF',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        chart: {
          1: 'hsl(var(--chart-1))',
          2: 'hsl(var(--chart-2))',
          3: 'hsl(var(--chart-3))',
          4: 'hsl(var(--chart-4))',
          5: 'hsl(var(--chart-5))',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar-background))',
          foreground: 'hsl(var(--sidebar-foreground))',
          primary: 'hsl(var(--sidebar-primary))',
          'primary-foreground': 'hsl(var(--sidebar-primary-foreground))',
          accent: 'hsl(var(--sidebar-accent))',
          'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
          border: 'hsl(var(--sidebar-border))',
          ring: 'hsl(var(--sidebar-ring))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
    },
  },
  plugins: [daisyui, tailwindcssAnimate, typography],
}
