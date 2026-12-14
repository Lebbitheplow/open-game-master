// Reuse the complete upstream behavioural scenario, including reduced
// motion, image editing, settings and axe, with the Russian UI installed.
import popScare from './163-pop-scare.mjs';

const scenario = {
  name: 'russian-pop-scare',
  viewports: popScare.viewports,
  run: t => popScare.run({ ...t, locale: 'ru' }),
};

export default scenario;
