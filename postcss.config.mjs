import path from "node:path";

const config = {
  plugins: {
    "@tailwindcss/postcss": {},
    // After Tailwind: pixel font sizes become rem, so Text size reaches them
    // (scripts/lib/font-rem.mjs). By full path: Turbopack's PostCSS worker
    // resolves a relative name from its own folder, not this one.
    [path.join(process.cwd(), "scripts", "postcss-font-rem.mjs")]: {},
  },
};

export default config;
