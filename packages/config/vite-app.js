// Shared Vite settings for the three web apps: the theme boot script, a font preload and how the bundle is cut.

// Runs before the first paint, so a dark page never flashes light. Same key and rules as packages/ui/src/theme.ts.
const THEME_BOOT = `(function(){var d=document.documentElement,m;try{m=localStorage.getItem("2m.theme")}catch(e){}
if(m==="dark"||(m!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches)){d.classList.add("dark");
var t=document.querySelector('meta[name="theme-color"]');if(t)t.content="#171B30"}})()`;

/** @returns {import("vite").Plugin} */
export function appHead() {
  return {
    name: "2m-app-head",
    transformIndexHtml: {
      order: "post",
      handler(source, ctx) {
        // Straight after the theme-color tag it changes, and ahead of the stylesheets that would hold it up.
        const html = source.replace(/<meta name="theme-color"[^>]*>/, (tag) => `${tag}\n    <script>${THEME_BOOT}</script>`);
        const tags = [];
        // Every page needs the Latin face at once; without this it is only found after the CSS has loaded.
        const font = Object.keys(ctx.bundle ?? {}).find((f) => /jakarta-sans-latin-wght-normal.*\.woff2$/.test(f));
        if (font) tags.push({ tag: "link", attrs: { rel: "preload", as: "font", type: "font/woff2", crossorigin: "", href: `/${font}` }, injectTo: "head" });
        return { html, tags };
      },
    },
  };
}

// Libraries change far less often than the apps, so they keep their own files and stay cached between deploys.
const CHUNKS = [
  ["map", /[\\/]node_modules[\\/].*leaflet/],
  ["react", /[\\/]node_modules[\\/](.*[\\/])?(react|react-dom|scheduler|react-router|react-router-dom|@remix-run[\\/]router)[\\/]/],
  ["data", /[\\/]node_modules[\\/](.*[\\/])?(@tanstack|axios)[\\/]/],
];

/** @type {import("vite").BuildOptions} */
export const appBuild = {
  rollupOptions: {
    // The contracts define zod schemas at module level. The apps use few of them, so unused ones may be dropped.
    treeshake: { manualPureFunctions: ["z"] },
    output: { manualChunks: (id) => CHUNKS.find(([, test]) => test.test(id))?.[0] },
  },
};
