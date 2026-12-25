import type { Plugin } from 'vite';

/**
 * The browser only finds a font after it has downloaded and read the CSS. This asks for it straight away,
 * by the hashed name that the build gave it.
 */
export function preloadFont(): Plugin {
  let base = '/';
  return {
    name: 'preload-font',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const font = Object.keys(bundle ?? {}).find((file) => file.endsWith('.woff2'));
        if (!font) return;
        return [
          {
            tag: 'link',
            attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: '', href: base + font },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
  };
}

/**
 * GitHub Pages can't send headers, so the demo carries its policy in the page. It has no server that could create
 * a nonce, so inline styles are allowed there. Scripts still only come from the site itself, but Trusted Types are off,
 * because the Web Worker that stands in for the server is started from an address.
 */
export function demoPolicy(): Plugin {
  return {
    name: 'demo-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: {
          'http-equiv': 'Content-Security-Policy',
          content:
            "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'",
        },
        injectTo: 'head-prepend',
      },
    ],
  };
}
