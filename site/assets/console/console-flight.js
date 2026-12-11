(() => {
  const hero = document.querySelector(".console-hero");
  const header = document.querySelector(".console-head");
  if (!hero || !header) return;
  const tracks = Array.from(hero.querySelectorAll(".flight-track"));
  if (!tracks.length || !window.Animation?.prototype.updatePlaybackRate) return;

  const layers = tracks.map((track, i) => ({ track, depth: (i + 1) / tracks.length, animation: null }));
  const passingStar = hero.querySelector(".passing-star");
  if (passingStar) {
    let quietPasses = 0;
    function startPass() {
      passingStar.hidden = quietPasses > 0;
      if (quietPasses > 0) {
        quietPasses--;
        return;
      }
      passingStar.style.backgroundColor = Math.random() < 0.5 ? "var(--flight-blue)" : "var(--flight-gold)";
      passingStar.style.top = `${20 + Math.random() * 60}%`;
      quietPasses = 3 + Math.floor(Math.random() * 3);
    }
    passingStar.parentElement.addEventListener("animationiteration", (event) => {
      if (event.animationName === "console-flight") startPass();
    });
    startPass();
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let visible = true,
    bounds,
    previousPoint,
    pointerHeight = 0;
  let impulseX = 0,
    impulseY = 0,
    steer = 0,
    pitch = 0;
  let frame = 0,
    lastTime;

  const clamp = (value) => Math.max(-1, Math.min(1, value));

  function drawMotion() {
    for (const layer of layers) {
      const { track, depth } = layer;
      layer.animation ??= track
        .getAnimations()
        .find((animation) => animation.animationName === "console-flight");
      // Pitch exchanges speed between foreground and background. Diagonal sweeps amplify the near layers.
      const horizontal = 0.44 * Math.abs(steer) + steer * (0.1 + 1.4 * depth ** 2);
      const rate = 1 + horizontal - pitch * (depth - 0.5) * 1.45 + Math.abs(steer * pitch) * 0.55 * depth;
      layer.animation?.updatePlaybackRate(Math.max(0.24, Math.min(3.5, rate)));
      const lift = -pitch * (depth - 0.48) * 38 + steer * pointerHeight * (1 + 5 * depth);
      track.style.translate = `0 ${lift.toFixed(3)}px`;
    }
  }

  function tick(now) {
    const dt = lastTime === undefined ? 1 / 60 : Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;
    const follow = 1 - Math.exp(-dt / 0.085),
      decay = Math.exp(-dt / 0.24);
    steer += (impulseX - steer) * follow;
    pitch += (impulseY - pitch) * follow;
    impulseX *= decay;
    impulseY *= decay;
    if (Math.max(Math.abs(steer), Math.abs(pitch), Math.abs(impulseX), Math.abs(impulseY)) < 0.002) {
      impulseX = impulseY = steer = pitch = 0;
      frame = 0;
      lastTime = undefined;
    } else {
      frame = requestAnimationFrame(tick);
    }
    drawMotion();
  }

  function move(event) {
    if (event.pointerType === "touch" || !visible || document.hidden || reduced.matches) return;
    if (!bounds) {
      const field = tracks.at(-1).parentElement.getBoundingClientRect();
      bounds = {
        left: field.left,
        right: field.right,
        bottom: field.bottom,
        top: header.getBoundingClientRect().top,
        middle: field.top + field.height / 2,
        height: field.height,
      };
    }
    const { clientX: x, clientY: y, pointerId } = event;
    if (
      x < bounds.left ||
      x > bounds.right ||
      y < bounds.top ||
      y > bounds.bottom ||
      event.target.closest?.(".life-tools, .review-nav")
    ) {
      previousPoint = null;
      return;
    }
    if (previousPoint?.pointerId === pointerId) {
      impulseX = clamp(impulseX + (x - previousPoint.x) / 140);
      impulseY = clamp(impulseY + (y - previousPoint.y) / 85);
      pointerHeight = clamp(((y - bounds.middle) * 2) / bounds.height);
      if (!frame) frame = requestAnimationFrame(tick);
    }
    previousPoint = { x, y, pointerId };
  }

  function clearBounds() {
    bounds = previousPoint = null;
  }

  function syncMotion() {
    const paused = !visible || document.hidden || reduced.matches;
    document.documentElement.toggleAttribute("data-flight-paused", document.hidden);
    hero.toggleAttribute("data-flight-paused", paused);
    clearBounds();
    if (!paused) return;
    cancelAnimationFrame(frame);
    frame = 0;
    impulseX = impulseY = steer = pitch = 0;
    lastTime = undefined;
    for (const layer of layers) {
      layer.animation?.updatePlaybackRate(1);
      layer.animation = null;
      layer.track.style.removeProperty("translate");
    }
  }

  document.addEventListener("pointermove", move, { passive: true });
  document.documentElement.addEventListener("pointerleave", clearBounds);
  document.addEventListener("pointercancel", clearBounds);
  window.addEventListener("blur", clearBounds);
  window.addEventListener("scroll", clearBounds, { passive: true });
  window.addEventListener("resize", clearBounds);
  const size = new ResizeObserver(clearBounds);
  size.observe(hero);
  size.observe(header);
  const view = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.target === hero) {
        visible = entry.isIntersecting;
        syncMotion();
      } else {
        entry.target.toggleAttribute("data-flight-paused", !entry.isIntersecting);
      }
    }
  });
  view.observe(hero);
  for (const surface of document.querySelectorAll(
    ".card-stars, .footer-stars, .life-generate, .project-rail",
  ))
    view.observe(surface);
  document.addEventListener("visibilitychange", syncMotion);
  reduced.addEventListener("change", syncMotion);
  syncMotion();
})();
