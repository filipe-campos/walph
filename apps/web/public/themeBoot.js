/* global document, localStorage, window */
// Classic script loaded first in the <head>: applies the stored theme and language before the first paint (no inline
// script because of the CSP). The keys and values are a contract with the web app's preferences module.
;(function () {
  try {
    var root = document.documentElement
    var theme = localStorage.getItem('walph.web.theme')
    var light =
      theme === 'light' ||
      (theme !== 'dark' && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)
    if (light) root.dataset.theme = 'light'
    var meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', light ? '#e8e6f0' : '#0a090f')
    var language = localStorage.getItem('walph.web.language')
    if (language === 'pt-BR' || language === 'en' || language === 'es') root.lang = language
  } catch {
    // storage blocked or unreadable: the dark default holds until the app applies the preferences
  }
})()
