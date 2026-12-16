/* Sammelstelle der Gebaeude: BUILD (je Geraeteart), ICON_BUILD (Symbol -> Modell), compBuild (Bauteile), newCtx. Eigentliche Modelle in c3build_a.js, c3build_b.js, c3comp.js. */
import { BUILD_A } from './c3build_a.js';
import { BUILD_B } from './c3build_b.js';
export { newCtx } from './c3bkit.js';
export { compBuild, updateComp } from './c3comp.js';
export const BUILD = Object.assign({}, BUILD_A, BUILD_B);
export const ICON_BUILD = { laptop: 'laptop', gpu: 'gpu', server: 'server', mini: 'mini', printer: 'printer', board: 'board', router: 'router', globe: 'globe', cloud: 'cloud', cloudserver: 'cloudserver', disk: 'disk', mail: 'mail', git: 'git', spark: 'spark', pulse: 'pulse' };
