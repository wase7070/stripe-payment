import { fileURLToPath } from 'node:url';

// Static pages only: the existing Express server stays the one and only backend.
// The build writes index.html and pay.html, so links already sent to customers keep working.
export default {
  output: 'export',
  trailingSlash: false,
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
};
