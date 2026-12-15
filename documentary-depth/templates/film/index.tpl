<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="assets/vendor/gsap.min.js"></script>
    <script type="importmap">
      { "imports": { "three": "./assets/vendor/three/three.module.js", "three/addons/": "./assets/vendor/three/addons/" } }
    </script>
    <style>
      @font-face { font-family: "Cormorant Garamond"; src: url(assets/fonts/CormorantGaramond.ttf) format("truetype"); font-weight: 300 700; }
      @font-face { font-family: "EB Garamond"; src: url(assets/fonts/EBGaramond.ttf) format("truetype"); font-weight: 400 800; font-style: normal; }
      @font-face { font-family: "EB Garamond"; src: url(assets/fonts/EBGaramond-Italic.ttf) format("truetype"); font-weight: 400 800; font-style: italic; }
      @font-face { font-family: "Courier Prime"; src: url(assets/fonts/CourierPrime-Regular.ttf) format("truetype"); font-weight: 400; }
      @font-face { font-family: "Courier Prime"; src: url(assets/fonts/CourierPrime-Bold.ttf) format("truetype"); font-weight: 700; }
      @font-face { font-family: "UnifrakturMaguntia"; src: url(assets/fonts/UnifrakturMaguntia.ttf) format("truetype"); font-weight: 400; }
      @font-face { font-family: "IBM Plex Mono"; src: url(assets/fonts/IBMPlexMono-Medium.ttf) format("truetype"); font-weight: 500; }
      @font-face { font-family: "IBM Plex Mono"; src: url(assets/fonts/IBMPlexMono-SemiBold.ttf) format("truetype"); font-weight: 600; }
      @font-face { font-family: "Old Standard TT"; src: url(assets/fonts/OldStandard-Regular.ttf) format("truetype"); font-weight: 400; }
      @font-face { font-family: "Old Standard TT"; src: url(assets/fonts/OldStandard-Bold.ttf) format("truetype"); font-weight: 700; }
      @font-face { font-family: "Montserrat"; src: url(assets/fonts/Montserrat.ttf) format("truetype"); font-weight: 100 900; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1920px; height: 1080px; overflow: hidden; background: #0a1114; }
      #stage { position: absolute; inset: 0; width: 1920px; height: 1080px; display: block; z-index: 1; }
      canvas[layoutsubtree] { position: absolute; left: 0; top: 0; z-index: -1; pointer-events: none; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-fps="30" data-start="0" data-duration="10" data-width="1920" data-height="1080">
      <canvas id="stage" width="1920" height="1080"></canvas>
    </div>
    <script type="module">
      // One camera over one world, no cuts. The look: 8-sample motion blur, depth of field, grain, vignette, a soft bloom.
      import { Stage } from "./assets/vendor/launch.js";
      import { film } from "./film.js";
      await document.fonts.ready;
      const stage = new Stage({ canvas: document.getElementById("stage"), width: 1920, height: 1080, fps: 30, samples: 8, maxSamples: 24, blurStep: 4, shutter: 172,
        fov: 32, background: "#0a1114", dof: { strength: 15, max: 18 }, grain: 0.045, vignette: 0.3, bloom: { strength: 0.45, threshold: 0.84 } });
      const tl = gsap.timeline({ paused: true });
      await film(stage, tl, {});
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
