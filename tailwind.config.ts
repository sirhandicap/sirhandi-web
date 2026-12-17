import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './lib/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        obsidian: '#080C15',
        navy: '#0D1429',
        panel: '#101726',
        panelSoft: '#172033',
        gold: '#D4AF37',
        goldSoft: '#EED278',
        silver: '#CBD5E1',
      },
      fontFamily: {
        sans: ['var(--font-be-vietnam)', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
