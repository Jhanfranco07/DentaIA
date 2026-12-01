"use client";

import { useEffect, useId, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { DENTITIONS, toothName, type Dentition } from "./dental-model";
import "./dental-viewer.css";

const options: Dentition[] = ["Temporal", "Mixta", "Permanente"];

function canRenderWebGL() {
  try { const canvas = document.createElement("canvas"); return Boolean(canvas.getContext("webgl2")); }
  catch { return false; }
}

function buildTooth(fdi: string, upper: boolean) {
  const index = Number(fdi[1]);
  const molar = index >= 6 || (Number(fdi[0]) >= 5 && index >= 4);
  const canine = index === 3;
  const width = molar ? 0.38 : canine ? 0.29 : 0.32;
  const height = molar ? 0.57 : canine ? 0.76 : 0.67;
  const outline = [
    new THREE.Vector2(0.04, 0), new THREE.Vector2(width * 0.58, 0.03),
    new THREE.Vector2(width * 0.96, height * 0.22),
    new THREE.Vector2(width, height * 0.65),
    new THREE.Vector2(width * 0.82, height * 0.93),
    new THREE.Vector2(width * (canine ? 0.05 : 0.66), height),
    new THREE.Vector2(0, height * (canine ? 1.08 : 1)),
  ];
  const crown = new THREE.Mesh(
    new THREE.LatheGeometry(outline, 20),
    new THREE.MeshPhysicalMaterial({ color: "#fffaf0", roughness: 0.32, metalness: 0, clearcoat: 0.35 }),
  );
  crown.scale.z = molar ? 0.88 : 0.7;
  crown.rotation.z = upper ? Math.PI : 0;
  crown.userData.fdi = fdi;
  return crown;
}

type DentalViewerProps = {
  dentition?: Dentition;
  selectedTooth?: string | null;
  onDentitionChange?: (value: Dentition) => void;
  onToothChange?: (value: string) => void;
};

export default function DentalViewer(props: DentalViewerProps = {}) {
  const toothSelectId = useId();
  const stage = useRef<HTMLDivElement>(null);
  const archesRef = useRef<{
    upper: THREE.Group;
    lower: THREE.Group;
    gums: THREE.Mesh[];
    render: () => void;
  } | null>(null);
  const [archView, setArchView] = useState<"both" | "upper" | "lower">("both");
  const [showGums, setShowGums] = useState(true);
  const [opening, setOpening] = useState(65);
  const controlsRef = useRef<OrbitControls | null>(null);
  const highlightRef = useRef<(fdi: string | null) => void>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const [localDentition, setDentition] = useState<Dentition>("Mixta");
  const dentition = props.dentition ?? localDentition;
  const [localSelected, setLocalSelected] = useState<string | null>("16");
  const teeth = [...DENTITIONS[dentition].upper, ...DENTITIONS[dentition].lower];
  const preferred = props.selectedTooth === undefined ? localSelected : props.selectedTooth;
  const selected = preferred && teeth.includes(preferred) ? preferred : null;
  const onToothChange = props.onToothChange;
  const selectionHandler = useRef(onToothChange);
  useEffect(() => {
    selectionHandler.current = onToothChange;
  }, [onToothChange]);
  const setSelected = (value: string) => {
    setLocalSelected(value);
    selectionHandler.current?.(value);
  };
  const [available, setAvailable] = useState<boolean | null>(null);

  useEffect(() => setAvailable(canRenderWebGL()), []);
  useEffect(() => {
    if (!available || !stage.current) return;
    const host = stage.current;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 0.25, 12.5);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    } catch {
      setAvailable(false);
      return;
    }
    cameraRef.current = camera;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);
    const onContextLost = () => setAvailable(false);
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.setAttribute("aria-label", "Modelo dental tridimensional ilustrativo. Arrastra para rotar y usa la rueda o los botones para acercar.");
    renderer.domElement.setAttribute("role", "img");
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.minDistance = 6;
    controls.maxDistance = 20;
    controls.enablePan = false;
    controlsRef.current = controls;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8ba4aa, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 2.3);
    key.position.set(-4, 6, 9);
    scene.add(key);
    const model = new THREE.Group();
    scene.add(model);
    const pickable: THREE.Mesh[] = [];
    const upperGroup = new THREE.Group();
    const lowerGroup = new THREE.Group();
    const gums: THREE.Mesh[] = [];
    model.add(upperGroup, lowerGroup);
    const pink = new THREE.MeshStandardMaterial({ color: "#e6a6a7", roughness: 0.7 });
    for (const [arch, upper] of [[DENTITIONS[dentition].upper, true], [DENTITIONS[dentition].lower, false]] as const) {
      const group = upper ? upperGroup : lowerGroup;
      const count = arch.length;
      const points: THREE.Vector3[] = [];
      arch.forEach((fdi, i) => {
        const angle = Math.PI * (i / (count - 1));
        const x = Math.cos(angle) * 3.5;
        const z = Math.sin(angle) * 2.6;
        const y = 0;
        points.push(new THREE.Vector3(x, y, z));
        const tooth = buildTooth(fdi, upper);
        tooth.position.set(x, upper ? y - 0.12 : y + 0.12, z + 0.08);
        tooth.rotation.y = -Math.cos(angle) * 0.36;
        group.add(tooth);
        pickable.push(tooth);
      });
      const gum = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, 0.27, 12, false), pink);
      group.add(gum);
      gums.push(gum);
    }
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down: { x: number; y: number } | null = null;
    const onDown = (event: PointerEvent) => { down = { x: event.clientX, y: event.clientY }; };
    const onUp = (event: PointerEvent) => {
      if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
      const bounds = renderer.domElement.getBoundingClientRect();
      pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(pickable.filter(tooth => tooth.parent?.visible), false)[0];
      if (hit?.object.userData.fdi) {
        const fdi = hit.object.userData.fdi as string;
        setLocalSelected(fdi);
        selectionHandler.current?.(fdi);
      }
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);
    const render = () => renderer.render(scene, camera);
    archesRef.current = {
      upper: upperGroup,
      lower: lowerGroup,
      gums,
      render,
    };
    highlightRef.current = fdi => {
      for (const tooth of pickable) {
        const active = tooth.userData.fdi === fdi;
        const material = tooth.material as THREE.MeshPhysicalMaterial;
        material.color.set(active ? "#b3e6e2" : "#fffaf0");
        material.emissive.set(active ? "#176d77" : "#000000");
        material.emissiveIntensity = active ? 0.22 : 0;
      }
      render();
    };
    controls.addEventListener("change", render);
    const resize = () => {
      const width = host.clientWidth; const height = host.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      render();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
    return () => {
      observer.disconnect();
      controls.removeEventListener("change", render);
      controls.dispose();
      highlightRef.current = null;
      archesRef.current = null;
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      model.traverse(object => { if (object instanceof THREE.Mesh) { object.geometry.dispose(); if (object.material !== pink) (object.material as THREE.Material).dispose(); } });
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      pink.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
      controlsRef.current = null; cameraRef.current = null;
    };
  }, [available, dentition]);

  useEffect(() => highlightRef.current?.(selected), [available, dentition, selected]);

  useEffect(() => {
    const arches = archesRef.current;
    if (!arches) return;
    const gap = 0.8 + opening * 0.018;
    arches.upper.position.y = gap;
    arches.lower.position.y = -gap;
    arches.upper.visible = archView !== "lower";
    arches.lower.visible = archView !== "upper";
    arches.gums.forEach(gum => { gum.visible = showGums; });
    arches.render();
  }, [available, dentition, archView, showGums, opening]);

  const setCameraView = (view: "front" | "upper" | "lower") => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    controls.target.set(0, 0, 1);
    if (view === "front") camera.position.set(0, 0.5, 13);
    if (view === "upper") camera.position.set(0, -10, 1.1);
    if (view === "lower") camera.position.set(0, 10, 1.1);
    controls.update();
  };

  const changeDentition = (value: Dentition) => {
    setDentition(value);
    props.onDentitionChange?.(value);
    if (props.selectedTooth === undefined) setSelected(value === "Temporal" ? "54" : value === "Mixta" ? "16" : "36");
  };
  const zoom = (factor: number) => {
    if (!cameraRef.current || !controlsRef.current) return;
    cameraRef.current.position.multiplyScalar(factor).clampLength(6, 20);
    controlsRef.current.update();
  };
  const reset = () => { cameraRef.current?.position.set(0, 0.25, 12.5); controlsRef.current?.reset(); };
  return <section className="kids-dental" aria-label="Visor dental 3D ilustrativo">
    <div className="kids-dental-top"><span className="kids-dental-notice">Modelo ilustrativo · simulación educativa</span><div className="kids-dental-options" role="group" aria-label="Dentición">{options.map(value => <button key={value} type="button" aria-pressed={dentition === value} onClick={() => changeDentition(value)}>{value}</button>)}</div></div>
    {available === false ? <div className="kids-dental-fallback" role="status"><strong>Vista 3D no disponible en este dispositivo</strong><p>Explora las piezas por numeración FDI con el selector FDI.</p></div> : <div className="kids-dental-canvas" ref={stage} />}
    {available === true && <><div className="kids-dental-bottom"><div className="kids-dental-controls"><button type="button" onClick={() => { if (cameraRef.current) { cameraRef.current.position.set(0, 7.5, 8); controlsRef.current?.update(); } }}>Rotar</button><button type="button" onClick={() => zoom(0.8)}>Acercar</button><button type="button" onClick={() => zoom(1.25)}>Alejar</button><button type="button" onClick={reset}>Restablecer</button></div><span>{DENTITIONS[dentition].description}</span></div>
    <div className="kids-dental-anatomy">
      <div role="group" aria-label="Arcadas">
        <button type="button" aria-pressed={archView === "both"} onClick={() => { setArchView("both"); setCameraView("front"); }}>Ambas</button>
        <button type="button" aria-pressed={archView === "upper"} onClick={() => { setArchView("upper"); setCameraView("upper"); }}>Superior</button>
        <button type="button" aria-pressed={archView === "lower"} onClick={() => { setArchView("lower"); setCameraView("lower"); }}>Inferior</button>
        <button type="button" aria-pressed={!showGums} onClick={() => setShowGums(value => !value)}>{showGums ? "Solo dientes" : "Mostrar enc\u00edas"}</button>
      </div>
      <label>
        Apertura de arcadas
        <input type="range" min={0} max={100} value={opening} onChange={event => setOpening(Number(event.target.value))} />
      </label>
    </div>
    </>}
    <div className="kids-dental-detail"><label htmlFor={toothSelectId}>Pieza FDI</label><select id={toothSelectId} value={selected ?? ""} onChange={event => setSelected(event.target.value)}><option value="" disabled>Selecciona una pieza</option>{teeth.map(fdi => <option key={fdi} value={fdi}>{fdi}</option>)}</select><span aria-live="polite">{selected ? `Pieza ${selected}: ${toothName(selected)}` : "Selecciona una pieza"}</span></div>
  </section>;
}
