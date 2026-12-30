"use client";

import { useEffect, useRef } from "react";

type ThreeModule = typeof import("three");

/// A quietly sculptural WebGL backdrop: interlocking terracotta/gold orbits, a soft
/// luminous core, floating kobo tokens and warm dust. It sits behind the interface and
/// never intercepts input. Everything is disposed on unmount.
///
/// - devicePixelRatio capped at 1.5; animation pauses when the tab is hidden
/// - prefers-reduced-motion renders one static frame and skips the loop
/// - palette updates live when `data-theme` changes
/// - any WebGL failure leaves the CSS aurora wash beneath untouched
export default function ThreeBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;
    const canvas: HTMLCanvasElement = canvasEl;

    let disposed = false;
    let cleanup = () => {};

    async function boot() {
      let THREE: ThreeModule;
      try {
        THREE = await import("three");
      } catch {
        return;
      }
      if (disposed) return;

      let renderer: import("three").WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          canvas: canvasRef.current ?? undefined,
          alpha: true,
          antialias: true,
          powerPreference: "low-power",
        });
      } catch {
        return;
      }

      const reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      let reduced = reduceQuery.matches;
      let theme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
      camera.position.set(0, 0, 11);

      const palette = {
        accent: new THREE.Color("#B04A2F"),
        gold: new THREE.Color("#F2A900"),
        ink: new THREE.Color("#221E1A"),
        warm: new THREE.Color("#E8A83E"),
      };

      function setPalette(mode: string) {
        if (mode === "dark") {
          palette.accent.set("#D4785C");
          palette.gold.set("#F0B454");
          palette.ink.set("#F5F1EC");
          palette.warm.set("#E8A83E");
        } else {
          palette.accent.set("#B04A2F");
          palette.gold.set("#F2A900");
          palette.ink.set("#221E1A");
          palette.warm.set("#E8A83E");
        }
        orbitA.material.color.copy(palette.accent);
        orbitB.material.color.copy(palette.gold);
        orbitC.material.color.copy(palette.warm);
        core.material.color.copy(palette.gold);
        core.material.emissive.copy(palette.accent);
        dust.material.color.copy(palette.gold);
        glowWarm.material.color.copy(palette.accent);
        glowGold.material.color.copy(palette.gold);
        tokenMatGold.color.copy(palette.gold);
        tokenMatAccent.color.copy(palette.accent);
        particles.material.color.copy(palette.gold);
      }

      // ---- soft glow sprites (canvas textures - no external assets) ------------------
      function radialTexture(inner: string, outer: string) {
        const size = 256;
        const c = document.createElement("canvas");
        c.width = size;
        c.height = size;
        const ctx = c.getContext("2d");
        if (ctx) {
          const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
          g.addColorStop(0, inner);
          g.addColorStop(0.45, outer);
          g.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, size, size);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
      }

      const glowWarm = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: radialTexture("rgba(176,74,47,0.32)", "rgba(176,74,47,0.10)"),
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          opacity: 0.9,
        }),
      );
      glowWarm.position.set(5.2, 1.2, -6);
      glowWarm.scale.set(11, 11, 1);
      scene.add(glowWarm);

      const glowGold = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: radialTexture("rgba(242,169,0,0.22)", "rgba(242,169,0,0.06)"),
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          opacity: 0.8,
        }),
      );
      glowGold.position.set(-4.8, -3.4, -7);
      glowGold.scale.set(9, 9, 1);
      scene.add(glowGold);

      // ---- lighting ----------------------------------------------------------------
      scene.add(new THREE.AmbientLight(0xffe8d2, 1.1));
      const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
      key.position.set(4, 5, 8);
      scene.add(key);
      const warm = new THREE.PointLight(0xd4785c, 18, 18);
      warm.position.set(-5, 2, 4);
      scene.add(warm);
      const gold = new THREE.PointLight(0xf2a900, 16, 16);
      gold.position.set(4, -3, 5);
      scene.add(gold);

      // ---- orbital sculpture -------------------------------------------------------
      const sculpture = new THREE.Group();
      scene.add(sculpture);

      const orbitA = new THREE.Mesh(
        new THREE.TorusGeometry(2.15, 0.045, 18, 190),
        new THREE.MeshStandardMaterial({
          color: palette.accent,
          metalness: 0.72,
          roughness: 0.26,
          emissive: palette.accent,
          emissiveIntensity: 0.08,
        }),
      );
      orbitA.rotation.set(1.08, 0.25, -0.45);
      sculpture.add(orbitA);

      const orbitB = new THREE.Mesh(
        new THREE.TorusGeometry(2.75, 0.022, 14, 200),
        new THREE.MeshStandardMaterial({
          color: palette.gold,
          metalness: 0.82,
          roughness: 0.2,
          emissive: palette.gold,
          emissiveIntensity: 0.1,
        }),
      );
      orbitB.rotation.set(0.72, -0.5, 0.9);
      sculpture.add(orbitB);

      const orbitC = new THREE.Mesh(
        new THREE.TorusGeometry(3.45, 0.012, 10, 220),
        new THREE.MeshBasicMaterial({
          color: palette.warm,
          transparent: true,
          opacity: 0.42,
        }),
      );
      orbitC.rotation.set(1.32, 0.15, 0.35);
      sculpture.add(orbitC);

      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.58, 24),
        new THREE.MeshPhysicalMaterial({
          color: palette.gold,
          emissive: palette.accent,
          emissiveIntensity: 0.22,
          metalness: 0.35,
          roughness: 0.22,
          clearcoat: 1,
          clearcoatRoughness: 0.18,
          transparent: true,
          opacity: 0.92,
        }),
      );
      sculpture.add(core);

      const coreHalo = new THREE.Mesh(
        new THREE.TorusGeometry(0.9, 0.008, 8, 120),
        new THREE.MeshBasicMaterial({
          color: palette.gold,
          transparent: true,
          opacity: 0.32,
        }),
      );
      coreHalo.rotation.x = 1.2;
      sculpture.add(coreHalo);

      // ---- floating kobo tokens ----------------------------------------------------
      const tokenGroup = new THREE.Group();
      sculpture.add(tokenGroup);

      const tokenGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.06, 40);
      tokenGeo.rotateX(Math.PI / 2);
      const tokenMatGold = new THREE.MeshStandardMaterial({
        color: palette.gold,
        metalness: 0.85,
        roughness: 0.25,
        transparent: true,
        opacity: 0.78,
      });
      const tokenMatAccent = new THREE.MeshStandardMaterial({
        color: palette.accent,
        metalness: 0.55,
        roughness: 0.35,
        transparent: true,
        opacity: 0.55,
      });

      const tokens: {
        mesh: import("three").Mesh;
        base: import("three").Vector3;
        phase: number;
        speed: number;
        spin: number;
      }[] = [];
      const tokenSpecs = [
        [-3.8, 2.1, -1.5, 0],
        [-4.6, -1.2, -2.2, 1],
        [4.4, -1.1, -2.0, 0],
        [5.6, 2.6, -3.4, 1],
        [-2.2, -3.0, -1.0, 0],
        [2.8, 3.2, -2.8, 1],
        [-5.4, 1.2, -3.8, 0],
        [3.7, -2.9, -1.4, 1],
        [-1.4, 3.5, -3.1, 0],
        [1.8, -3.8, -2.6, 1],
        [6.2, -0.3, -4.2, 0],
        [-6.0, -2.6, -4.0, 0],
      ] as const;

      tokenSpecs.forEach(([x, y, z, mat], i) => {
        const mesh = new THREE.Mesh(tokenGeo, mat === 0 ? tokenMatGold : tokenMatAccent);
        const base = new THREE.Vector3(x, y, z);
        mesh.position.copy(base);
        const scale = 0.65 + ((i * 37) % 50) / 100;
        mesh.scale.setScalar(scale);
        mesh.rotation.set(i * 0.7, i * 1.1, i * 0.3);
        tokenGroup.add(mesh);
        tokens.push({
          mesh,
          base,
          phase: i * 0.83,
          speed: 0.22 + (i % 5) * 0.045,
          spin: 0.18 + (i % 4) * 0.08,
        });
      });

      // ---- drifting gold dust ------------------------------------------------------
      const DUST_COUNT = 520;
      const dustPositions = new Float32Array(DUST_COUNT * 3);
      for (let i = 0; i < DUST_COUNT; i += 1) {
        const r = 4 + Math.random() * 10;
        const theta = Math.random() * Math.PI * 2;
        const z = -12 + Math.random() * 10;
        dustPositions[i * 3] = Math.cos(theta) * r;
        dustPositions[i * 3 + 1] = Math.sin(theta) * r * 0.62;
        dustPositions[i * 3 + 2] = z;
      }
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
      const dust = new THREE.Points(
        dustGeo,
        new THREE.PointsMaterial({
          color: palette.gold,
          size: 0.055,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
        }),
      );
      scene.add(dust);

      // A second, finer near-field particle layer for depth.
      const PARTICLE_COUNT = 90;
      const pPositions = new Float32Array(PARTICLE_COUNT * 3);
      const pSeeds = new Float32Array(PARTICLE_COUNT * 3);
      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        pPositions[i * 3] = (Math.random() - 0.5) * 16;
        pPositions[i * 3 + 1] = (Math.random() - 0.5) * 10;
        pPositions[i * 3 + 2] = -2 - Math.random() * 4;
        pSeeds[i * 3] = Math.random() * Math.PI * 2;
        pSeeds[i * 3 + 1] = 0.4 + Math.random() * 0.9;
        pSeeds[i * 3 + 2] = 0.15 + Math.random() * 0.25;
      }
      const particlesGeo = new THREE.BufferGeometry();
      particlesGeo.setAttribute("position", new THREE.BufferAttribute(pPositions, 3));
      const particles = new THREE.Points(
        particlesGeo,
        new THREE.PointsMaterial({
          color: palette.gold,
          size: 0.09,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      scene.add(particles);

      // ---- layout / resize ---------------------------------------------------------
      let width = 1;
      let height = 1;
      let sculptureX = 3.4;
      let sculptureY = 0.1;

      function resize() {
        width = window.innerWidth || 1;
        height = window.innerHeight || 1;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        const wide = width >= 1100;
        // Keep the sculpture mostly in the outer right edge on wide screens and low
        // center on small screens so text always stays legible.
        sculptureX = wide ? 4.25 : width >= 700 ? 2.5 : 0.9;
        sculptureY = wide ? 0.35 : -2.15;
        if (!wide) {
          sculpture.scale.setScalar(width < 700 ? 0.72 : 0.86);
        } else {
          sculpture.scale.setScalar(1);
        }
        camera.updateProjectionMatrix();
        applyStaticPose();
        renderer.render(scene, camera);
      }

      // ---- pointer parallax --------------------------------------------------------
      const pointer = { x: 0, y: 0 };
      const smooth = { x: 0, y: 0 };
      let scrollY = window.scrollY || 0;

      function onPointerMove(e: PointerEvent) {
        pointer.x = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
        pointer.y = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      }
      function onScroll() {
        scrollY = window.scrollY || 0;
      }

      function applyStaticPose() {
        sculpture.position.set(sculptureX, sculptureY, -2.6);
        sculpture.rotation.set(-0.08, -0.4, 0.08);
        camera.position.set(0, 0, 11);
        camera.lookAt(0, 0, 0);
        glowWarm.position.set(sculptureX * 0.8 + 1.8, 1.2, -6);
        glowGold.position.set(-4.8, -3.4, -7);
        dust.rotation.z = 0.12;
      }

      // ---- animation ---------------------------------------------------------------
      let raf = 0;
      let last = performance.now();
      let elapsed = 0;

      function renderFrame(now: number) {
        raf = 0;
        if (disposed) return;
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        elapsed += dt;

        smooth.x += (pointer.x - smooth.x) * 0.035;
        smooth.y += (pointer.y - smooth.y) * 0.035;

        // Sculpture orbits slowly, nudged by pointer + scroll.
        sculpture.rotation.x = -0.08 + Math.sin(elapsed * 0.14) * 0.1 + smooth.y * 0.14;
        sculpture.rotation.y = -0.4 + elapsed * 0.06 + smooth.x * 0.22;
        sculpture.rotation.z = 0.08 + Math.cos(elapsed * 0.12) * 0.08;
        sculpture.position.y = sculptureY + Math.sin(elapsed * 0.35) * 0.18 - Math.min(scrollY, 900) * 0.0009;

        orbitA.rotation.z = -0.45 + elapsed * 0.1;
        orbitB.rotation.z = 0.9 - elapsed * 0.075;
        orbitC.rotation.z = 0.35 + elapsed * 0.05;
        core.rotation.y = elapsed * 0.24;
        core.rotation.x = Math.sin(elapsed * 0.2) * 0.15;
        coreHalo.rotation.z = elapsed * 0.2;

        tokenGroup.rotation.y = -smooth.x * 0.16 + elapsed * 0.02;
        tokenGroup.rotation.x = smooth.y * 0.1;
        for (const t of tokens) {
          t.mesh.position.y = t.base.y + Math.sin(elapsed * t.speed + t.phase) * 0.32;
          t.mesh.position.x = t.base.x + Math.cos(elapsed * t.speed * 0.6 + t.phase) * 0.12;
          t.mesh.rotation.y += dt * t.spin;
          t.mesh.rotation.z += dt * t.spin * 0.35;
        }

        dust.rotation.z = 0.12 + elapsed * 0.012;
        dust.rotation.y = smooth.x * 0.05;

        // Gentle drift for near particles.
        const attr = particlesGeo.getAttribute("position") as import("three").BufferAttribute;
        for (let i = 0; i < PARTICLE_COUNT; i += 1) {
          const sx = pSeeds[i * 3];
          const sy = pSeeds[i * 3 + 1];
          const sp = pSeeds[i * 3 + 2];
          attr.setX(i, pPositions[i * 3] + Math.sin(elapsed * sp + sx) * 0.35);
          attr.setY(i, pPositions[i * 3 + 1] + Math.cos(elapsed * sp * 0.8 + sy) * 0.28);
        }
        attr.needsUpdate = true;

        camera.position.x = smooth.x * 0.55;
        camera.position.y = -smooth.y * 0.35;
        camera.lookAt(0, 0, 0);

        glowWarm.position.y = 1.2 + Math.sin(elapsed * 0.22) * 0.4;
        glowWarm.position.x = sculptureX * 0.8 + 1.8 + Math.cos(elapsed * 0.18) * 0.3;

        renderer.render(scene, camera);
      }

      function schedule() {
        if (disposed || reduced || document.hidden || raf) return;
        last = performance.now();
        raf = requestAnimationFrame(renderFrame);
      }

      function stop() {
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      }

      // ---- events + observers ------------------------------------------------------
      const onVisibility = () => {
        if (document.hidden) stop();
        else schedule();
      };

      const themeObserver = new MutationObserver(() => {
        theme = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
        setPalette(theme);
        if (reduced) renderer.render(scene, camera);
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });

      const onReduceChange = (e: MediaQueryListEvent) => {
        reduced = e.matches;
        if (reduced) {
          stop();
          applyStaticPose();
          renderer.render(scene, camera);
        } else {
          schedule();
        }
      };

      window.addEventListener("resize", resize, { passive: true });
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("scroll", onScroll, { passive: true });
      document.addEventListener("visibilitychange", onVisibility);
      reduceQuery.addEventListener("change", onReduceChange);

      const el = canvasRef.current === canvas ? canvas : canvas;
      el.style.opacity = "0";
      el.style.transition = "opacity 1.1s ease";

      setPalette(theme);
      resize();
      if (!reduced) {
        el.style.opacity = "1";
        schedule();
      } else {
        el.style.opacity = "0.85";
      }

      cleanup = () => {
        stop();
        window.removeEventListener("resize", resize);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("scroll", onScroll);
        document.removeEventListener("visibilitychange", onVisibility);
        reduceQuery.removeEventListener("change", onReduceChange);
        themeObserver.disconnect();

        scene.traverse((obj) => {
          const mesh = obj as import("three").Mesh;
          if (mesh.geometry) mesh.geometry.dispose();
          const mat = mesh.material as import("three").Material | import("three").Material[] | undefined;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else if (mat) mat.dispose();
        });
        glowWarm.material.map?.dispose();
        glowGold.material.map?.dispose();
        renderer.dispose();
      };
    }

    boot();

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="absolute inset-0 h-full w-full"
      style={{ touchAction: "none" }}
    />
  );
}
