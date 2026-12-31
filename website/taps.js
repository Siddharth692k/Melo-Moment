// Tap sounds: a short, soft clap (like the app's) when a link or button is pressed.
// Made in the browser with the Web Audio API; off switch in the footer, remembered.
(function () {
  const KEY = 'melo-tap-sounds';
  let ctx = null;
  let noise = null;
  const on = () => localStorage.getItem(KEY) !== 'off';

  function clap() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ctx = ctx || new AudioCtx();
    if (!noise) {
      noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.08), ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
    }
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1600;
    band.Q.value = 0.9;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.22, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
    src.connect(band).connect(gain).connect(ctx.destination);
    src.start(t);
    src.stop(t + 0.09);
  }

  document.addEventListener('click', function (e) {
    const target = e.target.closest('a, button, [role="button"]');
    if (!target || target.id === 'play' || !on()) return;
    clap();
  });

  const toggle = document.getElementById('tap-sounds');
  if (toggle) {
    const show = () => {
      toggle.textContent = on() ? 'Tap sounds: on' : 'Tap sounds: off';
      toggle.setAttribute('aria-pressed', String(on()));
    };
    toggle.addEventListener('click', function () {
      localStorage.setItem(KEY, on() ? 'off' : 'on');
      show();
      if (on()) clap();
    });
    show();
  }
})();
