import type { LayoutDef } from '../types';
import { blackletterEdition } from './BlackletterEdition';
import { breakingNews } from './BreakingNews';
import { featureStory } from './FeatureStory';
import { frontPage } from './FrontPage';
import { wantedPoster } from './WantedPoster';

/** Every layout Mom can pick, in the order shown in the editor. */
export const LAYOUTS: LayoutDef[] = [frontPage, breakingNews, wantedPoster, featureStory, blackletterEdition];
