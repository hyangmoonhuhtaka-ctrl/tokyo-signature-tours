// Load the official embed as the visitor approaches the post, independently of GA4.
(() => {
  const post = document.querySelector('#instagram .instagram-media');
  if (!post) return;

  function loadPost() {
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.instagram.com/embed.js';
    document.body.appendChild(script);
  }

  if (!('IntersectionObserver' in window)) {
    loadPost();
    return;
  }
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    loadPost();
  }, { rootMargin: '500px 0px' });
  observer.observe(post);
})();
