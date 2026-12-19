const resources = 'blob: data: https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://esm.sh https://fonts.bunny.net https://fonts.googleapis.com https://fonts.gstatic.com https://unpkg.com';
const imageHosts = 'https://i.ibb.co https://*.i.ibb.co https://iili.io https://*.iili.io https://freeimage.host https://*.freeimage.host';

/** Native page documents share one resource policy across every publishing channel. */
export const pagePolicy = `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' ${resources}; style-src 'unsafe-inline' ${resources}; img-src ${resources} ${imageHosts}; font-src ${resources}; media-src ${resources}; worker-src blob:; connect-src blob: data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';`;

// srcdoc inherits the article CSP. The shell also loads the site's own assets and navigation.
export const pageShellPolicy = pagePolicy.replace("frame-src 'none'", "frame-src 'self' blob: data:")
  .replace("script-src ", "script-src 'self' ").replace("style-src ", "style-src 'self' ")
  .replace('img-src ', "img-src 'self' ").replace('font-src ', "font-src 'self' ")
  .replace('media-src ', "media-src 'self' ").replace('connect-src ', "connect-src 'self' ");
