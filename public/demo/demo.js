(function () {
  const video = document.getElementById('demo-video');
  const cover = document.getElementById('demo-play');
  if (!video || !cover) return;
  const hide = () => cover.classList.add('hidden');
  cover.addEventListener('click', async () => {
    hide();
    try { await video.play(); } catch { video.controls = true; }
  });
  video.addEventListener('play', hide);
  video.addEventListener('click', hide);
})();
