/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/renderer/index.html',
    './src/renderer/src/**/*.{js,ts,jsx,tsx}'
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        studio: {
          bg: '#0a0d14',
          card: '#121722',
          cardHover: '#181f2d',
          border: '#1f293d',
          accent: '#6366f1',
          accentHover: '#4f46e5',
          gold: '#f59e0b',
          success: '#10b981',
          danger: '#ef4444'
        }
      }
    }
  },
  plugins: []
}
