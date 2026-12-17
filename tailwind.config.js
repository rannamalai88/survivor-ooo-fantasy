/** @type {import('tailwindcss').Config} */
// Colours map to the CSS variables in src/styles/globals.css, so every class
// follows the active light/dark theme and supports alpha (e.g. bg-accent/10).
const token = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        canvas: token('canvas'),
        surface: token('surface'),
        raised: token('raised'),
        ink: token('ink'),
        muted: token('muted'),
        faint: token('faint'),
        line: token('line'),
        accent: token('accent'),
        'accent-fill': token('accent-fill'),
        'on-accent': token('on-accent'),
        positive: token('positive'),
        negative: token('negative'),
        warn: token('warn'),
        savu: token('savu'),
        'savu-on': token('savu-on'),
        toka: token('toka'),
        'toka-on': token('toka-on'),
        dina: token('dina'),
        'dina-on': token('dina-on'),
        tovuto: token('tovuto'),
        'tovuto-on': token('tovuto-on'),
        // Season Wrapped stage (see globals.css)
        'wrap-1': token('wrap-1'),
        'wrap-2': token('wrap-2'),
        'wrap-3': token('wrap-3'),
        'wrap-4': token('wrap-4'),
        'wrap-5': token('wrap-5'),
        'wrap-6': token('wrap-6'),
        'wrap-on': token('wrap-on'),
        'wrap-pop': token('wrap-pop'),
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        pop: 'var(--shadow-pop)',
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
      borderRadius: {
        xl: '14px',
        '2xl': '18px',
      },
    },
  },
  plugins: [],
};
