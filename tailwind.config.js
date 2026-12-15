/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#16191a',
        mute: '#5f655f',
        line: '#e2e2dc',
        soft: '#f5f5f1',
        track: '#ebebe5',
        bar: '#323b35',
        acc: '#f0532d',
      },
      fontFamily: {
        sans: ['"Noto Sans SC"', '"PingFang SC"', '"Microsoft YaHei"', 'sans-serif'],
        num: ['"Barlow Condensed"', '"Noto Sans SC"', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
