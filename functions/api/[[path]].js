// Cloudflare Pages Function: hands every request under this folder to the Aero Atlas server
// (SSOJet sign-in + workspace API). Static files are served without it.
export { onRequest } from '../../server/app.js';
