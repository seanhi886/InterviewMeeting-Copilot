/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Segoe UI Variable"',
          '"Segoe UI"',
          '"Yu Gothic UI"',
          '"Meiryo UI"',
          '"Microsoft YaHei UI"',
          'system-ui',
          'sans-serif'
        ],
        mono: ['"Cascadia Code"', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
}
