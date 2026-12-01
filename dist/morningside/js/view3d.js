// The block in three dimensions: real footprints raised to their recorded roof heights, lit by the sun
// for the chosen date and hour. Blue blocks on a black board, the pixel map as the ground, and
// glowing markers for places and robots.
import * as THREE from '../vendor/three.module.js';
import {OrbitControls} from '../vendor/OrbitControls.js';
import {paintStatic, PIXEL} from './view2d.js';
import {sunDirection} from './sun.js';

export function createView3D(canvas) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  renderer.setPixelRatio(window.devicePixelRatio || 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05060a');
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 3000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2.05;

  const hemi = new THREE.HemisphereLight(0xffffff, 0x223355, 0.9);
  const sunLight = new THREE.DirectionalLight(0xffffff, 2.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(4096, 4096);
  Object.assign(sunLight.shadow.camera, {left: -260, right: 260, top: 260, bottom: -260, near: 1, far: 1400});
  sunLight.shadow.bias = -0.0005;
  scene.add(hemi, sunLight, sunLight.target);

  let base = null, ground = null, buildings = null;
  const agentMeshes = new Map();
  let places = null;
  const glow = color => new THREE.MeshLambertMaterial({color, emissive: color, emissiveIntensity: 0.45});
  const courierGeometry = new THREE.BoxGeometry(2.4, 2.4, 2.4), scoutGeometry = new THREE.SphereGeometry(1.4, 16, 12);
  const courierMaterial = glow(PIXEL.courier), scoutMaterial = glow(PIXEL.scout);
  const markerGeometry = new THREE.BoxGeometry(2.6, 5, 2.6);
  const markerMaterials = Object.fromEntries(['depot', 'charger', 'checkpoint', 'door'].map(kind => [kind, glow(PIXEL[kind])]));

  function buildBuildings() {
    const group = new THREE.Group(), blue = new THREE.MeshLambertMaterial({color: PIXEL.building, emissive: '#0b1d66', emissiveIntensity: 0.6});
    const edge = new THREE.LineBasicMaterial({color: '#0a1446'});
    for (const building of base.buildings) {
      const [outer, ...holes] = building.outline;
      const shape = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const hole of holes) shape.holes.push(new THREE.Path(hole.map(([x, z]) => new THREE.Vector2(x, -z))));
      const geometry = new THREE.ExtrudeGeometry(shape, {depth: Math.max(3, building.height), bevelEnabled: false});
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, blue);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh, new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 25), edge));
    }
    return group;
  }

  function setWorld(world) {
    const first = base !== world.base;
    base = world.base;
    const {W, H} = world.grid;
    if (first) {
      if (buildings) scene.remove(buildings);
      buildings = buildBuildings();
      scene.add(buildings);
      camera.position.set(W * 0.5 - 160, 260, H + 140);
      controls.target.set(W / 2, 0, H / 2);
    }
    if (ground) { scene.remove(ground); ground.material.map.dispose(); ground.geometry.dispose(); }
    const texture = new THREE.CanvasTexture(paintStatic(world));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({map: texture}));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(W / 2, 0, H / 2);
    ground.receiveShadow = true;
    scene.add(ground);
    if (places) scene.remove(places);
    places = new THREE.Group();
    for (const place of world.places) {
      const marker = new THREE.Mesh(markerGeometry, markerMaterials[place.kind]);
      marker.position.set(place.position.x, 2.5, place.position.z);
      marker.castShadow = true;
      places.add(marker);
    }
    scene.add(places);
    setSun(world.sun);
  }

  function setSun(sun) {
    const {W, H} = {W: base.width, H: base.height}, dir = sunDirection(sun.azimuth, base.rotationDegrees);
    const up = Math.max(0.02, Math.sin(sun.elevation * Math.PI / 180)), flat = Math.cos(Math.max(0, sun.elevation) * Math.PI / 180);
    sunLight.position.set(W / 2 + dir.x * flat * 600, up * 600, H / 2 + dir.z * flat * 600);
    sunLight.target.position.set(W / 2, 0, H / 2);
    const day = sun.elevation > 0;
    sunLight.intensity = day ? 2.0 : 0;
    hemi.intensity = day ? 0.9 : 0.35;
    scene.background = new THREE.Color(day ? '#05060a' : '#000000');
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    renderer.setSize(rect.width, rect.height, false);
    camera.aspect = rect.width / Math.max(1, rect.height);
    camera.updateProjectionMatrix();
  }

  function draw(sim, options = {}) {
    if (!base) return;
    const seen = new Set();
    for (const agent of sim?.agents || []) {
      let mesh = agentMeshes.get(agent);
      if (!mesh) {
        mesh = agent.type === 'courier' ? new THREE.Mesh(courierGeometry, courierMaterial) : new THREE.Mesh(scoutGeometry, scoutMaterial);
        mesh.castShadow = true;
        agentMeshes.set(agent, mesh);
        scene.add(mesh);
      }
      mesh.position.set(agent.position.x, 1.3, agent.position.z);
      mesh.rotation.y = -agent.heading;
      mesh.scale.setScalar(options.selected === agent.id ? 1.6 : 1);
      seen.add(agent);
    }
    for (const [agent, mesh] of agentMeshes) if (!seen.has(agent)) { scene.remove(mesh); agentMeshes.delete(agent); }
    controls.update();
    renderer.render(scene, camera);
  }

  return {canvas, setWorld, setSun, draw, resize};
}
