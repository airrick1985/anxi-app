// What this device can do with the model on a table.
const { userAgent, maxTouchPoints } = navigator;
// An iPad calls itself a Mac.
const apple = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
const android = /Android/.test(userAgent);
// A phone or a tablet in a hand, as opposed to the screen of the stand.
export const handheld = apple || android || /Mobi|HarmonyOS/.test(userAgent);

// 'quicklook', 'viewer' or why not: 'browser' when another app on the same phone could, 'none'.
export function placing() {
    // Scene Viewer sends the phone back here when it cannot start.
    if (location.hash === '#no-ar') return 'none';
    if (android) return 'viewer';
    if (!apple) return 'none';
    // Chat apps open links in a window of their own, which has no Quick Look. The big browsers do.
    if (window.webkit?.messageHandlers && !/CriOS|EdgiOS|FxiOS|GSA|DuckDuckGo/.test(userAgent)) return 'browser';
    return document.createElement('a').relList?.supports?.('ar') ? 'quicklook' : 'none';
}
// LINE hands a link with this mark over to the phone's own browser.
export const inLine = / Line\//.test(userAgent);
