import { mount as tornScatter } from './tornScatter';
import { mount as stripMosaic } from './stripMosaic';
import { mount as textOnPath } from './textOnPath';
import { mount as depthDrift } from './depthDrift';
import { mount as densityPortrait } from './densityPortrait';
import { mount as ticker3d } from './ticker3d';
import { mount as silhouetteFlow } from './silhouetteFlow';
import { mount as redactedStack } from './redactedStack';
import { mount as knotTie } from './knotTie';
import { mount as silhouetteRain } from './silhouetteRain';
import { mount as silhouetteSnow } from './silhouetteSnow';
import { mount as windGust } from './windGust';
import { mount as spotlightFace } from './spotlightFace';

// Order is the rotation order — /rando advances one slot every
// STYLE_ROTATION_MS (lib/randoConfig.js), cycling via DailyStyleText.
export const STYLES = [
  { name: 'torn-scatter', mount: tornScatter },
  { name: 'strip-mosaic', mount: stripMosaic },
  { name: 'text-on-path', mount: textOnPath },
  { name: 'depth-drift', mount: depthDrift },
  { name: 'density-portrait', mount: densityPortrait },
  { name: 'ticker-3d', mount: ticker3d, inRotation: false },
  { name: 'silhouette-flow', mount: silhouetteFlow, inRotation: false },
  { name: 'redacted-stack', mount: redactedStack },
  { name: 'knot-tie', mount: knotTie, inRotation: false },
  { name: 'silhouette-rain', mount: silhouetteRain },
  { name: 'silhouette-snow', mount: silhouetteSnow },
  { name: 'wind-gust', mount: windGust },
  { name: 'spotlight-face', mount: spotlightFace, inRotation: false },
];

// What /rando cycles through. Styles marked inRotation: false are out of
// it for the moment but still shown on /rando/preview.
export const ROTATION = STYLES.filter((s) => s.inRotation !== false);
