import type { HtmlTagDescriptor, Plugin } from 'vite';

const MEASUREMENT_ID_PATTERN = /^G-[A-Z0-9]+$/;

export function analyticsTags(measurementId: string): HtmlTagDescriptor[] {
  if (!MEASUREMENT_ID_PATTERN.test(measurementId)) {
    throw new Error(`Invalid Google Analytics measurement ID: ${measurementId}`);
  }
  return [
    {
      tag: 'script',
      attrs: {
        async: true,
        src: `https://www.googletagmanager.com/gtm.js?id=${measurementId}`,
      },
      injectTo: 'head-prepend',
    },
    {
      tag: 'script',
      children: [
        'window.dataLayer = window.dataLayer || [];\n',
        'function gtag(){dataLayer.push(arguments);}\n',
        "gtag('js', new Date());",
      ].join(''),
      injectTo: 'head-prepend',
    },
  ];
}

export function analyticsPlugin(measurementId: string | undefined): Plugin {
  return {
    name: 'cursordrop-site-analytics',
    transformIndexHtml(_html, context) {
      if (!measurementId) return [];
      if (/(^|\/)hero\.html$/.test(context.filename ?? '')) return [];
      return analyticsTags(measurementId);
    },
  };
}
