/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Comic Relief"', 'sans-serif'],
        sans: ['"Comic Relief"', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['"Comic Relief"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        canvas: '#FFFFFF',
        surface: '#FFFFFF',
        ink: '#000000',
      },
      boxShadow: {
        brutal: '4px 4px 0px 0px #000000',
        'brutal-sm': '2px 2px 0px 0px #000000',
        'brutal-lg': '6px 6px 0px 0px #000000',
      },
    },
  },
  plugins: [],
}
