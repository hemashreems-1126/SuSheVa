/** @type {import('tailwindcss').Config} */
// Susheva Bank design system: navy + teal banking look, Inter type, soft cards.
// `black` is remapped to the brand navy so older screens pick up the new look automatically.
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ['Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        black: '#0B1F3A',
        navy: { 950: '#071528', 900: '#0B1F3A', 800: '#12305A', 700: '#1B3F70', 100: '#DCE6F3', 50: '#EEF3FA' },
        brand: { DEFAULT: '#0F766E', 700: '#0B5E58', 600: '#0F766E', 500: '#14958A', 100: '#CCEAE6', 50: '#E7F5F3' },
        canvas: '#F5F7FA',
        surface: '#FFFFFF',
        ink: '#0F172A',
        line: '#E2E8F0',
      },
      boxShadow: {
        brutal: '0 1px 2px rgba(15,23,42,0.06), 0 1px 3px rgba(15,23,42,0.08)',
        'brutal-sm': '0 1px 2px rgba(15,23,42,0.06)',
        'brutal-lg': '0 4px 12px rgba(15,23,42,0.10)',
        card: '0 1px 2px rgba(15,23,42,0.05), 0 1px 3px rgba(15,23,42,0.07)',
      },
      borderRadius: { card: '14px' },
    },
  },
  plugins: [],
}
