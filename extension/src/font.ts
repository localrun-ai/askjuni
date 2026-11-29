import atkinson from '../../web/src/fonts/atkinson-hyperlegible-next-latin.woff2';

/**
 * The overlay's typeface, shipped inside the extension (Latin subset, SIL Open Font License) as embedded data, so no
 * request leaves the page and no page can probe for an extension file. Fonts must be declared on the document for a
 * shadow root to use them; the unique family name keeps it from touching the page's own fonts.
 */
export function installFont() {
  if (document.getElementById('askjuni-font')) return;
  const style = document.createElement('style');
  style.id = 'askjuni-font';
  style.textContent = `@font-face { font-family: "AskJuni Atkinson"; font-weight: 200 800; font-display: swap; src: url("${atkinson}") format("woff2"); }`;
  (document.head ?? document.documentElement).append(style);
}
