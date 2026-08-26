/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper:  '#F6F5F1',
        card:   '#FFFFFF',
        ink:    '#17140F',
        muted:  '#6B6459',
        line:   '#E2DFD7',
        pine:   { DEFAULT: '#14594A', dark: '#0E4034', light: '#E6F0ED' },
        brass:  { DEFAULT: '#8A6A16', light: '#F5EEDA' },
        clay:   { DEFAULT: '#9A3412', light: '#FBEBE4' },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        tape: '0 -8px 24px -12px rgba(23,20,15,0.25)',
      },
    },
  },
  plugins: [],
}
