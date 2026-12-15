// Runs before first paint so a dark workspace never flashes white.
(function () {
  var saved = {}
  try { saved = JSON.parse(localStorage.getItem('scenemargin-appearance')) || {} } catch (error) { saved = {} }
  var dark = saved.theme === 'dark' || (saved.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.dataset.paper = saved.whitePage ? 'white' : 'auto'
})()
