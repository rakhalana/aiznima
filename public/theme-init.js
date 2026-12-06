try {
  if (localStorage.getItem('aiznima:theme') === 'dark') {
    document.documentElement.classList.add('dark');
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', '#0B1120');
    }
  }
} catch {
  // Ignore storage restrictions
}
